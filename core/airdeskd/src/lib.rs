pub mod fabric;
pub mod frame;
pub mod grant;
pub mod lease;
pub mod pty;
pub mod replay;
pub mod server;
pub mod session;

pub use fabric::{FabricBridge, TrustedPeerRegistry, TERMINAL_ALPN, TERMINAL_CHANNEL};
pub use frame::{FrameError, TerminalFrame, TerminalFrameType, MAX_FRAME_BYTES};
pub use grant::{
    lease_id_for_token, token_from_lease_id, TerminalGrantClaims, TerminalGrantError,
    TerminalGrantVerifier,
};
pub use lease::{LeaseError, LeaseRegistry, TerminalLease, CAPABILITY_URI};
pub use pty::{PtyConfig, PtyHandle, PtySpawner, SpawnedPty, UnixPtySpawner};
pub use replay::{
    ReplayBuffer, ReplayChunk, ReplayResult, DEFAULT_MAX_REPLAY_BYTES, DEFAULT_MAX_REPLAY_CHUNKS,
};
pub use server::{handle_connection, handle_stream, serve_stdio, serve_unix};
pub use session::{Clock, Daemon, DaemonConfig, TerminalError, DEFAULT_MAX_CLIENTS};
