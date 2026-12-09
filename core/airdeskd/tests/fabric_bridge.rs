use std::os::unix::net::UnixStream;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use airdeskd::{
    Clock, Daemon, DaemonConfig, FabricBridge, PtyConfig, PtySpawner, SpawnedPty, TerminalFrame,
    TerminalFrameType, TERMINAL_ALPN, TERMINAL_CHANNEL,
};
use iroh::endpoint::presets;
use iroh::{Endpoint, RelayMode};
use tokio::io::AsyncReadExt;

#[derive(Default)]
struct FakeState {
    written: Mutex<Vec<u8>>,
    output: Mutex<Option<std::sync::mpsc::SyncSender<Vec<u8>>>>,
    spawns: AtomicUsize,
}

impl FakeState {
    fn emit(&self, data: &[u8]) {
        self.output
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .send(data.to_vec())
            .unwrap();
    }
}

#[derive(Clone, Default)]
struct FakeSpawner(Arc<FakeState>);

impl PtySpawner for FakeSpawner {
    fn spawn(&self, _config: &PtyConfig) -> std::io::Result<SpawnedPty> {
        self.0.spawns.fetch_add(1, Ordering::SeqCst);
        let (output_tx, output_rx) = std::sync::mpsc::sync_channel(64);
        let (_exit_tx, exit_rx) = std::sync::mpsc::sync_channel(1);
        *self.0.output.lock().unwrap() = Some(output_tx);
        Ok(SpawnedPty {
            handle: Box::new(FakeHandle(self.0.clone())),
            output: output_rx,
            exit: exit_rx,
        })
    }
}

struct FakeHandle(Arc<FakeState>);

impl airdeskd::PtyHandle for FakeHandle {
    fn write(&mut self, data: &[u8]) -> std::io::Result<()> {
        self.0.written.lock().unwrap().extend_from_slice(data);
        Ok(())
    }

    fn resize(&mut self, _columns: u16, _rows: u16) -> std::io::Result<()> {
        Ok(())
    }

    fn close(&mut self) {}
}

fn start_daemon(
    spawner: FakeSpawner,
    path: &std::path::Path,
    requester: &str,
    stop: Arc<AtomicBool>,
) {
    let now: Clock = Arc::new(|| 1_000);
    let daemon = Daemon::new(
        DaemonConfig::new(PtyConfig::shell("/bin/sh", Vec::new(), 80, 24)),
        Arc::new(spawner),
        Default::default(),
        now,
    );
    let lease = airdeskd::TerminalLease::new(
        "lease-1",
        "workspace",
        "application",
        requester,
        "s1",
        2_000,
        ["attach", "write", "resize", "detach"],
    )
    .unwrap();
    daemon.grant_lease(lease).unwrap();
    let daemon = Arc::new(daemon);
    let _ = std::fs::remove_file(path);
    let listener = std::os::unix::net::UnixListener::bind(path).unwrap();
    listener.set_nonblocking(true).unwrap();
    thread::spawn(move || {
        while !stop.load(Ordering::SeqCst) {
            match listener.accept() {
                Ok((stream, _)) => {
                    let daemon = daemon.clone();
                    thread::spawn(move || {
                        let _ = airdeskd::handle_connection(stream, daemon);
                    });
                }
                Err(_) => thread::sleep(Duration::from_millis(10)),
            }
        }
    });
}

async fn bind_loopback() -> Endpoint {
    Endpoint::builder(presets::Minimal)
        .relay_mode(RelayMode::Disabled)
        .clear_ip_transports()
        .bind_addr("127.0.0.1:0")
        .unwrap()
        .bind()
        .await
        .unwrap()
}

async fn send_wire(connection: &iroh::endpoint::Connection, payload: &[u8]) {
    let (mut send, _recv) = connection.open_bi().await.unwrap();
    let mut wire = Vec::with_capacity(5 + payload.len());
    wire.push(TERMINAL_CHANNEL);
    wire.extend_from_slice(&(payload.len() as u32).to_be_bytes());
    wire.extend_from_slice(payload);
    send.write_all(&wire).await.unwrap();
    send.finish().unwrap();
}

async fn receive_frame(connection: &iroh::endpoint::Connection) -> TerminalFrame {
    let (_send, mut recv) = connection.accept_bi().await.unwrap();
    let mut channel = [0u8; 1];
    recv.read_exact(&mut channel).await.unwrap();
    assert_eq!(channel[0], TERMINAL_CHANNEL);
    let mut length = [0u8; 4];
    recv.read_exact(&mut length).await.unwrap();
    let size = u32::from_be_bytes(length) as usize;
    assert!(size > 0 && size <= airdeskd::MAX_FRAME_BYTES);
    let mut payload = vec![0u8; size];
    recv.read_exact(&mut payload).await.unwrap();
    TerminalFrame::decode(&payload).unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn fabric_bridge_closes_untrusted_peers_before_opening_the_daemon_socket() {
    let spawner = FakeSpawner::default();
    let state = spawner.0.clone();
    let socket_path = std::env::temp_dir().join(format!(
        "airdeskd-fabric-untrusted-{}-{}.sock",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let stop = Arc::new(AtomicBool::new(false));
    start_daemon(spawner, &socket_path, "requester", stop.clone());

    let bridge_endpoint = bind_loopback().await;
    let bridge_addr = bridge_endpoint.addr();
    let bridge_socket = socket_path.clone();
    let connector_calls = Arc::new(AtomicUsize::new(0));
    let calls = connector_calls.clone();
    let router = FabricBridge::new(
        move || {
            calls.fetch_add(1, Ordering::SeqCst);
            UnixStream::connect(&bridge_socket)
        },
        Vec::new(),
    )
    .serve(bridge_endpoint.clone());

    let client_endpoint = bind_loopback().await;
    let connection = client_endpoint
        .connect(bridge_addr, TERMINAL_ALPN)
        .await
        .unwrap();
    tokio::time::timeout(Duration::from_secs(5), connection.closed())
        .await
        .expect("untrusted connection should be closed");

    assert_eq!(connector_calls.load(Ordering::SeqCst), 0);
    assert!(state.written.lock().unwrap().is_empty());
    assert_eq!(state.spawns.load(Ordering::SeqCst), 0);

    client_endpoint.close().await;
    router.shutdown().await.unwrap();
    bridge_endpoint.close().await;
    stop.store(true, Ordering::SeqCst);
    let _ = std::fs::remove_file(&socket_path);
}

#[tokio::test(flavor = "multi_thread")]
async fn fabric_bridge_hands_authenticated_endpoint_identity_to_the_daemon() {
    let spawner = FakeSpawner::default();
    let state = spawner.0.clone();
    let socket_path = std::env::temp_dir().join(format!(
        "airdeskd-fabric-trusted-{}-{}.sock",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let stop = Arc::new(AtomicBool::new(false));
    let client_endpoint = bind_loopback().await;
    let peer_id = client_endpoint.addr().id.to_string();
    start_daemon(spawner, &socket_path, "controller-device", stop.clone());

    let bridge_endpoint = bind_loopback().await;
    let bridge_addr = bridge_endpoint.addr();
    let bridge_socket = socket_path.clone();
    let trusted_peers = airdeskd::TrustedPeerRegistry::new(vec![
        (peer_id, "controller-device".to_string()),
    ]);
    let router = FabricBridge::with_registry(
        move || UnixStream::connect(&bridge_socket),
        trusted_peers.clone(),
    )
    .serve(bridge_endpoint.clone());
    let connection = client_endpoint
        .connect(bridge_addr, TERMINAL_ALPN)
        .await
        .unwrap();

    let attach = TerminalFrame::attach("s1", "client-iroh", "lease-1", 0);
    send_wire(&connection, &attach.encode().unwrap()).await;
    let response = receive_frame(&connection).await;
    assert_eq!(response.frame_type, TerminalFrameType::Attached);
    assert_eq!(state.spawns.load(Ordering::SeqCst), 1);

    trusted_peers.replace(Vec::new());
    tokio::time::timeout(Duration::from_secs(2), connection.closed())
        .await
        .expect("revoked peer connections should be closed promptly");

    connection.close(0u32.into(), b"test-done");
    client_endpoint.close().await;
    router.shutdown().await.unwrap();
    bridge_endpoint.close().await;
    stop.store(true, Ordering::SeqCst);
    let _ = std::fs::remove_file(&socket_path);
}
