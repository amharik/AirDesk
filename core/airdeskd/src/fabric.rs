use std::io;
use std::os::unix::net::UnixStream;
use std::sync::Arc;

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

pub struct FabricBridge {
    connect: DaemonConnector,
}

impl std::fmt::Debug for FabricBridge {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.debug_struct("FabricBridge").finish()
    }
}

impl FabricBridge {
    pub fn new(connect: impl Fn() -> io::Result<UnixStream> + Send + Sync + 'static) -> Self {
        Self {
            connect: Arc::new(connect),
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
        let daemon = match tokio::net::UnixStream::from_std(std_stream) {
            Ok(stream) => stream,
            Err(error) => {
                eprintln!("airdeskd-fabric: daemon socket registration failed: {error}");
                return Ok(());
            }
        };
        let (mut daemon_read, mut daemon_write) = daemon.into_split();

        let to_daemon_connection = connection.clone();
        let closed_connection = connection.clone();
        let to_daemon = tokio::spawn(async move {
            loop {
                let (_send, mut recv) = match to_daemon_connection.accept_bi().await {
                    Ok(stream) => stream,
                    Err(_) => break,
                };
                if route_to_daemon(&mut recv, &mut daemon_write)
                    .await
                    .is_err()
                {
                    break;
                }
            }
        });

        let from_daemon_connection = connection.clone();
        let from_daemon = tokio::spawn(async move {
            loop {
                let frame = match read_daemon_frame(&mut daemon_read).await {
                    Ok(frame) => frame,
                    Err(_) => break,
                };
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

        let mut to_daemon = to_daemon;
        let mut from_daemon = from_daemon;
        tokio::select! {
            _ = &mut to_daemon => from_daemon.abort(),
            _ = &mut from_daemon => to_daemon.abort(),
        }
        closed_connection.closed().await;
        Ok(())
    }
}

async fn route_to_daemon(
    recv: &mut RecvStream,
    daemon: &mut tokio::net::unix::OwnedWriteHalf,
) -> io::Result<()> {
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
