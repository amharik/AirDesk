use std::env;
use std::path::PathBuf;
use std::process;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use airdeskd::{
    serve_stdio, serve_unix, Clock, Daemon, DaemonConfig, LeaseRegistry, PtyConfig,
    TerminalGrantVerifier, UnixPtySpawner, DEFAULT_MAX_REPLAY_BYTES,
};

struct Options {
    socket: Option<PathBuf>,
    stdio: bool,
    shell: String,
    shell_args: Vec<String>,
    columns: u16,
    rows: u16,
    lease_file: Option<PathBuf>,
    grant_issuer: Option<(String, [u8; 32])>,
    max_replay_bytes: usize,
    max_clients: usize,
}

fn main() {
    let options = match parse_args() {
        Ok(options) => options,
        Err(message) => {
            eprintln!("{message}");
            process::exit(2);
        }
    };

    let leases = match &options.lease_file {
        Some(path) => match std::fs::read_to_string(path) {
            Ok(text) => match LeaseRegistry::from_records(&text) {
                Ok(leases) => leases,
                Err(error) => {
                    eprintln!("{error}");
                    process::exit(2);
                }
            },
            Err(error) => {
                eprintln!("cannot read lease file {}: {error}", path.display());
                process::exit(2);
            }
        },
        None => LeaseRegistry::new(),
    };

    let pty = PtyConfig::shell(
        options.shell,
        options.shell_args,
        options.columns,
        options.rows,
    );
    let mut config = DaemonConfig::new(pty);
    config.max_replay_bytes = options.max_replay_bytes;
    config.max_clients = options.max_clients;
    let now: Clock = Arc::new(epoch_millis);
    let daemon = Daemon::new(config, Arc::new(UnixPtySpawner), leases, now);
    let daemon = match options.grant_issuer {
        Some((issuer, public_key)) => {
            daemon.with_terminal_grants(TerminalGrantVerifier::new(issuer, public_key))
        }
        None => daemon,
    };
    let daemon = Arc::new(daemon);

    if options.stdio {
        if let Err(error) = serve_stdio(daemon) {
            eprintln!("airdeskd stdio failed: {error}");
            process::exit(1);
        }
        return;
    }
    let socket = options.socket.expect("socket is present without stdio");
    eprintln!("airdeskd listening on {}", socket.display());
    if let Err(error) = serve_unix(&socket, daemon) {
        eprintln!("airdeskd failed: {error}");
        process::exit(1);
    }
}

fn parse_args() -> Result<Options, String> {
    let mut socket = None;
    let mut stdio = false;
    let mut shell = env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string());
    let mut shell_args = Vec::new();
    let mut columns = 80;
    let mut rows = 24;
    let mut lease_file = None;
    let mut grant_issuer = None;
    let mut max_replay_bytes = DEFAULT_MAX_REPLAY_BYTES;
    let mut max_clients = 8;
    let mut arguments = env::args().skip(1);
    while let Some(argument) = arguments.next() {
        if argument == "--" {
            shell_args.extend(arguments);
            break;
        }
        let mut value = || {
            arguments
                .next()
                .ok_or_else(|| format!("missing value for {argument}"))
        };
        match argument.as_str() {
            "--socket" => socket = Some(PathBuf::from(value()?)),
            "--stdio" => stdio = true,
            "--shell" => shell = value()?,
            "--cols" => columns = parse(value()?, "columns")?,
            "--rows" => rows = parse(value()?, "rows")?,
            "--lease-file" => lease_file = Some(PathBuf::from(value()?)),
            "--grant-issuer" => grant_issuer = Some(parse_grant_issuer(&value()?)?),
            "--max-replay-bytes" => max_replay_bytes = parse(value()?, "max replay bytes")?,
            "--max-clients" => max_clients = parse(value()?, "max clients")?,
            "--help" | "-h" => {
                println!(
                    "airdeskd (--socket PATH | --stdio) [--shell PATH] [--cols N] [--rows N]\n\
                     \x20        [--lease-file PATH (legacy lease-v2)] [--grant-issuer DEVICE_ID=ED25519_PUBLIC_KEY_HEX (required)]\n\
                     \x20        [--max-replay-bytes N] [--max-clients N] [-- ARGS...]"
                );
                process::exit(0);
            }
            _ => return Err(format!("unknown argument {argument}")),
        }
    }
    if stdio && socket.is_some() {
        return Err("--stdio and --socket cannot be combined".to_string());
    }
    if !stdio && socket.is_none() {
        return Err("--socket PATH or --stdio is required".to_string());
    }
    if shell.is_empty() {
        return Err("invalid shell path".to_string());
    }
    if grant_issuer.is_none() {
        return Err(
            "--grant-issuer is required; the production daemon does not accept legacy lease-only authorization"
                .to_string(),
        );
    }
    Ok(Options {
        socket,
        stdio,
        shell,
        shell_args,
        columns,
        rows,
        lease_file,
        grant_issuer,
        max_replay_bytes,
        max_clients,
    })
}

fn parse_grant_issuer(value: &str) -> Result<(String, [u8; 32]), String> {
    let (device_id, encoded_key) = value
        .split_once('=')
        .ok_or_else(|| "--grant-issuer requires DEVICE_ID=ED25519_PUBLIC_KEY_HEX".to_string())?;
    if device_id.is_empty() || device_id.len() > 256 || device_id.contains(char::is_control) {
        return Err("--grant-issuer has an invalid device id".to_string());
    }
    if encoded_key.len() != 64 {
        return Err("--grant-issuer public key must be 32-byte hex".to_string());
    }
    let mut public_key = [0u8; 32];
    for (index, pair) in encoded_key.as_bytes().chunks_exact(2).enumerate() {
        let text = std::str::from_utf8(pair).map_err(|_| "invalid grant issuer key".to_string())?;
        public_key[index] = u8::from_str_radix(text, 16)
            .map_err(|_| "invalid grant issuer key".to_string())?;
    }
    Ok((device_id.to_string(), public_key))
}

fn parse<T: std::str::FromStr>(value: String, name: &str) -> Result<T, String> {
    value.parse().map_err(|_| format!("invalid {name}"))
}

fn epoch_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .try_into()
        .unwrap_or(u64::MAX)
}
