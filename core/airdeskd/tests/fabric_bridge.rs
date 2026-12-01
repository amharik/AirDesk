use std::os::unix::net::UnixStream;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use airdeskd::{
    Clock, Daemon, DaemonConfig, FabricBridge, PtyConfig, PtySpawner, SpawnedPty, TERMINAL_ALPN,
    TERMINAL_CHANNEL, TerminalFrame, TerminalFrameType,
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

fn start_daemon(spawner: FakeSpawner, path: &std::path::Path, stop: Arc<AtomicBool>) {
    let now: Clock = Arc::new(|| 1_000);
    let mut daemon = Daemon::new(
        DaemonConfig::new(PtyConfig::shell("/bin/sh", Vec::new(), 80, 24)),
        Arc::new(spawner),
        Default::default(),
        now,
    );
    let lease = airdeskd::TerminalLease::new(
        "lease-1",
        "workspace",
        "application",
        "requester",
        "s1",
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
async fn fabric_bridge_relays_terminal_frames_between_iroh_and_unix_socket() {
    let spawner = FakeSpawner::default();
    let state = spawner.0.clone();
    let socket_path = std::env::temp_dir().join(format!(
        "airdeskd-fabric-test-{}-{}.sock",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let stop = Arc::new(AtomicBool::new(false));
    start_daemon(spawner, &socket_path, stop.clone());

    let bridge_endpoint = bind_loopback().await;
    let bridge_addr = bridge_endpoint.addr();
    let bridge_socket = socket_path.clone();
    let router = FabricBridge::new(move || UnixStream::connect(&bridge_socket))
        .serve(bridge_endpoint.clone());

    let client_endpoint = bind_loopback().await;
    let connection = client_endpoint.connect(bridge_addr, TERMINAL_ALPN).await.unwrap();

    let attach = TerminalFrame::attach("s1", "client-iroh", "lease-1", 0);
    send_wire(&connection, &attach.encode().unwrap()).await;
    let attached = receive_frame(&connection).await;
    assert_eq!(attached.frame_type, TerminalFrameType::Attached);
    assert_eq!(attached.session_id, "s1");

    let mut data_request = TerminalFrame::data("s1", "client-iroh", 0, b"ping".to_vec());
    data_request.lease_id = Some("lease-1".to_string());
    send_wire(&connection, &data_request.encode().unwrap()).await;
    for _ in 0..50 {
        if String::from_utf8_lossy(&state.written.lock().unwrap()).contains("ping") {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert!(String::from_utf8_lossy(&state.written.lock().unwrap()).contains("ping"));

    state.emit(b"pong");
    let data = receive_frame(&connection).await;
    assert_eq!(data.frame_type, TerminalFrameType::Data);
    assert_eq!(data.data, b"pong".to_vec());
    assert_eq!(data.sequence, 1);

    connection.close(0u32.into(), b"test-done");
    client_endpoint.close().await;
    router.shutdown().await.unwrap();
    bridge_endpoint.close().await;
    stop.store(true, Ordering::SeqCst);
    let _ = std::fs::remove_file(&socket_path);
}
