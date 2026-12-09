use std::collections::HashMap;
use std::io;
use std::os::unix::net::UnixStream;
use std::sync::{Arc, RwLock};
use std::time::Duration;

use iroh::Endpoint;
use iroh::RelayMode;
use iroh::endpoint::presets;
use iroh::endpoint::{Connection, RecvStream};
use iroh::protocol::{AcceptError, ProtocolHandler, Router};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::frame::MAX_FRAME_BYTES;

pub const TERMINAL_ALPN: &[u8] = b"airdesk/terminal-fabric/0";
pub const TERMINAL_CHANNEL: u8 = 7;

type DaemonConnector = Arc<dyn Fn() -> io::Result<UnixStream> + Send + Sync>;

#[derive(Clone, Default)]
pub struct TrustedPeerRegistry {
    peers: Arc<RwLock<HashMap<String, String>>>,
}

impl TrustedPeerRegistry {
    pub fn new(peers: impl IntoIterator<Item = (String, String)>) -> Self {
        Self {
            peers: Arc::new(RwLock::new(peers.into_iter().collect())),
        }
    }

    pub fn replace(&self, peers: impl IntoIterator<Item = (String, String)>) {
        *self.peers.write().unwrap() = peers.into_iter().collect();
    }

    pub fn device_id(&self, endpoint_id: &str) -> Option<String> {
        self.peers.read().unwrap().get(endpoint_id).cloned()
    }
}

pub struct FabricBridge {
    connect: DaemonConnector,
    trusted_peers: TrustedPeerRegistry,
}

impl std::fmt::Debug for FabricBridge {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.debug_struct("FabricBridge").finish()
    }
}

impl FabricBridge {
    pub fn new(
        connect: impl Fn() -> io::Result<UnixStream> + Send + Sync + 'static,
        trusted_peers: impl IntoIterator<Item = (String, String)>,
    ) -> Self {
        Self::with_registry(connect, TrustedPeerRegistry::new(trusted_peers))
    }

    pub fn with_registry(
        connect: impl Fn() -> io::Result<UnixStream> + Send + Sync + 'static,
        trusted_peers: TrustedPeerRegistry,
    ) -> Self {
        Self {
            connect: Arc::new(connect),
            trusted_peers,
        }
    }

    pub fn serve(self, endpoint: Endpoint) -> Router {
        Router::builder(endpoint)
            .accept(TERMINAL_ALPN, self)
            .spawn()
    }
}

impl ProtocolHandler for FabricBridge {
    async fn accept(&self, connection: Connection) -> Result<(), AcceptError> {
        let endpoint_id = connection.remote_id().to_string();
        let Some(device_id) = self.trusted_peers.device_id(&endpoint_id) else {
            connection.close(0u32.into(), b"untrusted endpoint");
            return Ok(());
        };

        let std_stream = match (self.connect)() {
            Ok(stream) => stream,
            Err(error) => {
                eprintln!("airdeskd-fabric: daemon socket unavailable: {error}");
                return Ok(());
            }
        };
        if let Err(error) = std_stream.set_nonblocking(true) {
            eprintln!("airdeskd-fabric: daemon socket setup failed: {error}");
            return Ok(());
        }
        let mut daemon = match tokio::net::UnixStream::from_std(std_stream) {
            Ok(stream) => stream,
            Err(error) => {
                eprintln!("airdeskd-fabric: daemon socket registration failed: {error}");
                return Ok(());
            }
        };
        if let Err(error) = write_peer_identity(&mut daemon, &endpoint_id, &device_id).await {
            eprintln!("airdeskd-fabric: daemon peer identity handoff failed: {error}");
            return Ok(());
        }
        let (mut daemon_read, mut daemon_write) = daemon.into_split();

        let to_daemon_connection = connection.clone();
        let trusted_peers = self.trusted_peers.clone();
        let inbound_endpoint_id = endpoint_id.clone();
        let inbound_device_id = device_id.clone();
        let to_daemon = tokio::spawn(async move {
            loop {
                let (_send, mut recv) = match to_daemon_connection.accept_bi().await {
                    Ok(stream) => stream,
                    Err(_) => break,
                };
                if route_to_daemon(
                    &mut recv,
                    &mut daemon_write,
                    &trusted_peers,
                    &inbound_endpoint_id,
                    &inbound_device_id,
                )
                .await
                .is_err()
                {
                    break;
                }
            }
        });

        let from_daemon_connection = connection.clone();
        let output_registry = self.trusted_peers.clone();
        let output_endpoint_id = endpoint_id.clone();
        let output_device_id = device_id.clone();
        let from_daemon = tokio::spawn(async move {
            loop {
                let frame = match read_daemon_frame(&mut daemon_read).await {
                    Ok(frame) => frame,
                    Err(_) => break,
                };
                if output_registry.device_id(&output_endpoint_id).as_deref()
                    != Some(output_device_id.as_str())
                {
                    break;
                }
                let (mut send, _recv) = match from_daemon_connection.open_bi().await {
                    Ok(stream) => stream,
                    Err(_) => break,
                };
                if send.write_all(&frame).await.is_err() {
                    break;
                }
                if send.finish().is_err() {
                    break;
                }
            }
        });

        let monitor_connection = connection.clone();
        let monitor_registry = self.trusted_peers.clone();
        let monitor_endpoint_id = endpoint_id.clone();
        let monitor_device_id = device_id.clone();
        let monitor_revocation = tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_millis(100)).await;
                if monitor_registry.device_id(&monitor_endpoint_id).as_deref()
                    != Some(monitor_device_id.as_str())
                {
                    monitor_connection.close(0u32.into(), b"peer trust revoked");
                    break;
                }
            }
        });

        let mut to_daemon = to_daemon;
        let mut from_daemon = from_daemon;
        let mut monitor_revocation = monitor_revocation;
        tokio::select! {
            _ = &mut to_daemon => {
                from_daemon.abort();
                monitor_revocation.abort();
            },
            _ = &mut from_daemon => {
                to_daemon.abort();
                monitor_revocation.abort();
            },
            _ = &mut monitor_revocation => {
                to_daemon.abort();
                from_daemon.abort();
            },
        }
        closed_connection.closed().await;
        Ok(())
    }
}

async fn write_peer_identity(
    daemon: &mut tokio::net::UnixStream,
    endpoint_id: &str,
    device_id: &str,
) -> io::Result<()> {
    for identity in [endpoint_id, device_id] {
        if identity.is_empty()
            || identity.len() > 128
            || identity.chars().any(char::is_control)
        {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "peer identity length or content is invalid",
            ));
        }
    }
    daemon.write_all(b"ADPEER01").await?;
    for identity in [endpoint_id, device_id] {
        daemon
            .write_all(&(identity.len() as u16).to_be_bytes())
            .await?;
        daemon.write_all(identity.as_bytes()).await?;
    }
    daemon.flush().await
}

async fn route_to_daemon(
    recv: &mut RecvStream,
    daemon: &mut tokio::net::unix::OwnedWriteHalf,
    trusted_peers: &TrustedPeerRegistry,
    endpoint_id: &str,
    device_id: &str,
) -> io::Result<()> {
    if trusted_peers.device_id(endpoint_id).as_deref() != Some(device_id) {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "peer trust was revoked",
        ));
    }
    let mut channel = [0u8; 1];
    recv.read_exact(&mut channel)
        .await
        .map_err(io::Error::other)?;
    if channel[0] != TERMINAL_CHANNEL {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "unexpected fabric channel",
        ));
    }
    let mut length = [0u8; 4];
    recv.read_exact(&mut length)
        .await
        .map_err(io::Error::other)?;
    let size = u32::from_be_bytes(length) as usize;
    if size == 0 || size > MAX_FRAME_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "frame length out of range",
        ));
    }
    let mut payload = vec![0u8; size];
    recv.read_exact(&mut payload)
        .await
        .map_err(io::Error::other)?;
    daemon.write_all(&length).await?;
    daemon.write_all(&payload).await?;
    daemon.flush().await?;
    Ok(())
}

async fn read_daemon_frame(
    daemon: &mut tokio::net::unix::OwnedReadHalf,
) -> io::Result<Vec<u8>> {
    let mut length = [0u8; 4];
    daemon.read_exact(&mut length).await?;
    let size = u32::from_be_bytes(length) as usize;
    if size == 0 || size > MAX_FRAME_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "frame length out of range",
        ));
    }
    let mut payload = vec![0u8; size];
    daemon.read_exact(&mut payload).await?;
    let mut frame = Vec::with_capacity(5 + size);
    frame.push(TERMINAL_CHANNEL);
    frame.extend_from_slice(&length);
    frame.extend_from_slice(&payload);
    Ok(frame)
}

pub async fn bind_bridge_endpoint(
    bind_addr: &str,
    relay: bool,
) -> Result<Endpoint, Box<dyn std::error::Error + Send + Sync>> {
    let builder = Endpoint::builder(presets::Minimal).relay_mode(if relay {
        RelayMode::Default
    } else {
        RelayMode::Disabled
    });
    if relay {
        return Ok(builder.clear_ip_transports().bind().await?);
    }
    Ok(builder.bind_addr(bind_addr)?.bind().await?)
}
