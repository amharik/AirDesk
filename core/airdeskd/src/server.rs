use std::fs;
use std::io::{self, BufReader, Cursor, Read, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::fd::AsRawFd;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::Path;
use std::sync::mpsc::sync_channel;
use std::sync::Arc;
use std::thread;

use crate::frame::{FrameError, TerminalFrame};
use crate::session::Daemon;

const PEER_IDENTITY_MAGIC: &[u8; 8] = b"ADPEER01";
const MAX_PEER_IDENTITY_BYTES: usize = 128;

fn bind_unix_socket(path: &Path) -> io::Result<UnixListener> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_socket() => fs::remove_file(path)?,
        Ok(_) => {
            return Err(io::Error::new(
                io::ErrorKind::AlreadyExists,
                "refusing to replace a non-socket daemon path",
            ));
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    let listener = UnixListener::bind(path)?;
    fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
    Ok(listener)
}

pub fn serve_unix(path: &Path, daemon: Arc<Daemon>) -> io::Result<()> {
    let listener = bind_unix_socket(path)?;
    for connection in listener.incoming() {
        match connection {
            Ok(stream) => {
                let daemon = daemon.clone();
                thread::spawn(move || {
                    if let Err(error) = handle_connection(stream, daemon) {
                        eprintln!("airdeskd connection failed: {error}");
                    }
                });
            }
            Err(error) => eprintln!("airdeskd accept failed: {error}"),
        }
    }
    Ok(())
}

pub fn serve_stdio(daemon: Arc<Daemon>) -> io::Result<()> {
    handle_stream(BufReader::new(io::stdin()), io::stdout(), daemon)
}

fn read_peer_identity(reader: &mut impl Read) -> io::Result<String> {
    let mut length = [0; 2];
    reader.read_exact(&mut length)?;
    let length = u16::from_be_bytes(length) as usize;
    if length == 0 || length > MAX_PEER_IDENTITY_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "peer identity length out of range",
        ));
    }
    let mut identity = vec![0; length];
    reader.read_exact(&mut identity)?;
    let identity = String::from_utf8(identity)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "peer identity is not UTF-8"))?;
    if identity.chars().any(char::is_control) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "peer identity contains control characters",
        ));
    }
    Ok(identity)
}

pub fn handle_connection(stream: UnixStream, daemon: Arc<Daemon>) -> io::Result<()> {
    verify_peer_credentials(&stream)?;
    let writer = stream.try_clone()?;
    let mut reader = BufReader::new(stream);
    let mut initial = [0; PEER_IDENTITY_MAGIC.len()];
    match reader.read_exact(&mut initial) {
        Ok(()) => {}
        Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => return Ok(()),
        Err(error) => return Err(error),
    }

    if &initial == PEER_IDENTITY_MAGIC {
        let _endpoint_id = read_peer_identity(&mut reader)?;
        let device_id = read_peer_identity(&mut reader)?;
        handle_stream_with_identity(reader, writer, daemon, Some(device_id))
    } else {
        let reader = Cursor::new(initial).chain(reader);
        handle_stream_with_identity(reader, writer, daemon, None)
    }
}

pub fn handle_stream<R, W>(reader: R, writer: W, daemon: Arc<Daemon>) -> io::Result<()>
where
    R: Read,
    W: Write + Send + 'static,
{
    handle_stream_with_identity(reader, writer, daemon, None)
}

fn handle_stream_with_identity<R, W>(
    mut reader: R,
    writer: W,
    daemon: Arc<Daemon>,
    caller_device_id: Option<String>,
) -> io::Result<()>
where
    R: Read,
    W: Write + Send + 'static,
{
    let (sender, receiver) = sync_channel::<TerminalFrame>(256);
    let writer_thread = thread::spawn(move || {
        let mut writer = writer;
        while let Ok(frame) = receiver.recv() {
            if frame.write_to(&mut writer).is_err() {
                break;
            }
            if writer.flush().is_err() {
                break;
            }
        }
    });

    let mut client_id = None;
    loop {
        match TerminalFrame::read_from(&mut reader) {
            Ok(frame) => {
                // The paired device id is mapped from the authenticated Iroh endpoint
                // by the trusted bridge, never from the frame's untrusted client_id.
                match daemon.handle(frame.clone(), caller_device_id.as_deref(), sender.clone()) {
                    Ok(()) => {
                        if frame.client_id.is_some() {
                            client_id = frame.client_id.clone();
                        }
                    }
                    Err(error) => {
                        let _ = sender.try_send(TerminalFrame::error(
                            frame.session_id,
                            frame.client_id,
                            error.to_string(),
                        ));
                    }
                }
            }
            Err(FrameError::Closed) => break,
            Err(error) => {
                let _ = sender.try_send(TerminalFrame::error(
                    "unknown",
                    client_id.clone(),
                    error.to_string(),
                ));
                break;
            }
        }
    }

    if let Some(client_id) = client_id {
        daemon.detach_client(&client_id);
    }
    drop(sender);
    let _ = writer_thread.join();
    Ok(())
}

fn verify_peer_credentials(stream: &UnixStream) -> io::Result<()> {
    let peer_uid = unsafe {
        #[cfg(target_os = "linux")]
        {
            let mut credentials: libc::ucred = std::mem::zeroed();
            let mut length = std::mem::size_of::<libc::ucred>() as libc::socklen_t;
            let result = libc::getsockopt(
                stream.as_raw_fd(),
                libc::SOL_SOCKET,
                libc::SO_PEERCRED,
                &mut credentials as *mut _ as *mut libc::c_void,
                &mut length,
            );
            if result != 0 {
                return Err(io::Error::last_os_error());
            }
            credentials.uid
        }
        #[cfg(target_os = "macos")]
        {
            let mut uid: libc::uid_t = 0;
            let mut gid: libc::gid_t = 0;
            if libc::getpeereid(stream.as_raw_fd(), &mut uid, &mut gid) != 0 {
                return Err(io::Error::last_os_error());
            }
            uid
        }
        #[cfg(not(any(target_os = "linux", target_os = "macos")))]
        {
            let _ = stream;
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "peer credentials are unsupported on this platform",
            ));
        }
    };
    let expected_uid = unsafe { libc::geteuid() };
    if peer_uid != expected_uid {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "Unix socket peer uid is not trusted",
        ));
    }
    Ok(())
}



#[cfg(test)]
mod tests {
    use super::{bind_unix_socket, verify_peer_credentials};
    use std::os::unix::fs::PermissionsExt;
    use std::os::unix::net::UnixStream;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn socket_path(label: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!(
            "airdeskd-{label}-{}-{}.sock",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ))
    }

    #[test]
    fn unix_socket_is_private_and_does_not_replace_regular_files() {
        let path = socket_path("permissions");
        let listener = bind_unix_socket(&path).unwrap();
        let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        drop(listener);
        std::fs::remove_file(&path).unwrap();

        std::fs::write(&path, b"keep me").unwrap();
        let error = match bind_unix_socket(&path) {
            Ok(listener) => {
                drop(listener);
                panic!("regular files must not be replaced by the daemon socket");
            }
            Err(error) => error,
        };
        assert_eq!(error.kind(), std::io::ErrorKind::AlreadyExists);
        assert_eq!(std::fs::read(&path).unwrap(), b"keep me");
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn unix_peer_credentials_accept_the_current_user() {
        let (stream, _peer) = UnixStream::pair().unwrap();
        verify_peer_credentials(&stream).unwrap();
    }
}
