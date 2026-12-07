use std::collections::HashMap;
use std::io::Write;
use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::process::ExitCode;

use airdeskd::{FabricBridge, TERMINAL_ALPN};
use iroh::protocol::Router;

#[derive(Debug)]
struct Options {
    socket: PathBuf,
    bind_addr: String,
    relay: bool,
    trusted_peers: Vec<String>,
    peer_device_ids: HashMap<String, String>,
}

fn usage() -> String {
    "usage: airdeskd-fabric --socket <daemon socket> \\
     --trusted-peer <endpoint-id> --peer-device <endpoint-id>=<device-id>... \
     [--bind-addr <ip:port>] [--relay]"
        .to_string()
}

fn parse_args() -> Result<Options, String> {
    parse_args_from(std::env::args().skip(1))
}

fn parse_args_from(args: impl IntoIterator<Item = String>) -> Result<Options, String> {
    let mut options = Options {
        socket: PathBuf::from("/var/run/airdeskd.sock"),
        bind_addr: "0.0.0.0:0".to_string(),
        relay: false,
        trusted_peers: Vec::new(),
        peer_device_ids: HashMap::new(),
    };
    let mut args = args.into_iter();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--socket" => {
                options.socket = args
                    .next()
                    .ok_or_else(|| "--socket needs a path".to_string())?
                    .into();
            }
            "--bind-addr" => {
                options.bind_addr = args
                    .next()
                    .ok_or_else(|| "--bind-addr needs a value".to_string())?;
            }
            "--relay" => options.relay = true,
            "--trusted-peer" => {
                let endpoint_id = args
                    .next()
                    .ok_or_else(|| "--trusted-peer needs an endpoint id".to_string())?;
                if endpoint_id.is_empty()
                    || endpoint_id.trim() != endpoint_id
                    || endpoint_id.starts_with('-')
                    || endpoint_id.chars().any(char::is_control)
                {
                    return Err("--trusted-peer requires a valid endpoint id".to_string());
                }
                if options.trusted_peers.contains(&endpoint_id) {
                    return Err("--trusted-peer endpoint ids must be unique".to_string());
                }
                options.trusted_peers.push(endpoint_id);
            }
            "--peer-device" => {
                let mapping = args
                    .next()
                    .ok_or_else(|| "--peer-device needs <endpoint-id>=<device-id>".to_string())?;
                let (endpoint_id, device_id) = mapping
                    .split_once('=')
                    .ok_or_else(|| "--peer-device needs <endpoint-id>=<device-id>".to_string())?;
                if endpoint_id.is_empty()
                    || endpoint_id.trim() != endpoint_id
                    || endpoint_id.starts_with('-')
                    || endpoint_id.chars().any(char::is_control)
                    || device_id.is_empty()
                    || device_id.trim() != device_id
                    || device_id.starts_with('-')
                    || device_id.chars().any(char::is_control)
                {
                    return Err("--peer-device requires valid endpoint and device ids".to_string());
                }
                if options
                    .peer_device_ids
                    .insert(endpoint_id.to_string(), device_id.to_string())
                    .is_some()
                {
                    return Err("--peer-device endpoint ids must be unique".to_string());
                }
            }
            "--help" | "-h" => return Err(usage()),
            other => return Err(format!("unknown argument: {other}\n{}", usage())),
        }
    }
    if options.trusted_peers.is_empty() {
        return Err(format!("at least one --trusted-peer is required\n{}", usage()));
    }
    if options
        .trusted_peers
        .iter()
        .any(|peer| !options.peer_device_ids.contains_key(peer))
    {
        return Err("every --trusted-peer requires a matching --peer-device mapping".to_string());
    }
    if options
        .peer_device_ids
        .keys()
        .any(|peer| !options.trusted_peers.contains(peer))
    {
        return Err("--peer-device must refer to a --trusted-peer".to_string());
    }
    Ok(options)
}

#[cfg(test)]
mod tests {
    use super::parse_args_from;

    #[test]
    fn bridge_requires_an_explicit_trusted_peer_allowlist() {
        assert!(parse_args_from(Vec::<String>::new())
            .unwrap_err()
            .contains("at least one --trusted-peer"));
    }

    #[test]
    fn bridge_accepts_repeated_trusted_peers() {
        let options = parse_args_from(
            [
                "--trusted-peer",
                "peer-one",
                "--peer-device",
                "peer-one=device-one",
                "--trusted-peer",
                "peer-two",
                "--peer-device",
                "peer-two=device-two",
            ]
            .into_iter()
            .map(str::to_string),
        )
        .unwrap();
        assert_eq!(
            options.trusted_peers,
            vec!["peer-one".to_string(), "peer-two".to_string()]
        );
        assert_eq!(options.peer_device_ids["peer-one"], "device-one");
        assert_eq!(options.peer_device_ids["peer-two"], "device-two");
    }

    #[test]
    fn bridge_rejects_malformed_trusted_peer_values() {
        let error = parse_args_from(
            ["--trusted-peer", " --peer"]
                .into_iter()
                .map(str::to_string),
        )
        .unwrap_err();
        assert!(error.contains("valid endpoint id"));
    }

    #[test]
    fn bridge_requires_a_device_mapping_for_each_trusted_endpoint() {
        let error = parse_args_from(
            ["--trusted-peer", "peer-one"]
                .into_iter()
                .map(str::to_string),
        )
        .unwrap_err();
        assert!(error.contains("matching --peer-device mapping"));
    }
}

#[tokio::main]
async fn main() -> ExitCode {
    let options = match parse_args() {
        Ok(options) => options,
        Err(message) => {
            eprintln!("{message}");
            return ExitCode::from(2);
        }
    };
    let socket = options.socket.clone();
    let trusted_peers = options
        .trusted_peers
        .into_iter()
        .map(|endpoint_id| {
            let device_id = options.peer_device_ids[&endpoint_id].clone();
            (endpoint_id, device_id)
        })
        .collect::<Vec<_>>();
    let bridge = FabricBridge::new(move || UnixStream::connect(&socket), trusted_peers);
    let endpoint = match
        airdeskd::fabric::bind_bridge_endpoint(&options.bind_addr, options.relay).await
    {
        Ok(endpoint) => endpoint,
        Err(error) => {
            eprintln!("airdeskd-fabric failed to bind: {error}");
            return ExitCode::from(2);
        }
    };
    let addr = endpoint.addr();
    let direct_addrs: Vec<String> = addr.ip_addrs().map(ToString::to_string).collect();
    let relay_addrs: Vec<String> = addr.relay_urls().map(ToString::to_string).collect();
    let router = Router::builder(endpoint)
        .accept(TERMINAL_ALPN, bridge)
        .spawn();
    println!(
        "{{\"endpoint_id\":\"{}\",\"direct_addrs\":[{}],\"relay_addrs\":[{}],\"alpn\":\"{}\"}}",
        addr.id,
        direct_addrs.iter().map(|a| format!("\"{a}\"")).collect::<Vec<_>>().join(","),
        relay_addrs.iter().map(|a| format!("\"{a}\"")).collect::<Vec<_>>().join(","),
        String::from_utf8_lossy(TERMINAL_ALPN),
    );
    let _ = std::io::stdout().flush();
    tokio::signal::ctrl_c().await.ok();
    if let Err(error) = router.shutdown().await {
        eprintln!("airdeskd-fabric shutdown failed: {error}");
        return ExitCode::from(2);
    }
    ExitCode::SUCCESS
}
