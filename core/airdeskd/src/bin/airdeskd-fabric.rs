use std::io::Write;
use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::process::ExitCode;

use airdeskd::{FabricBridge, TERMINAL_ALPN};
use iroh::protocol::Router;

struct Options {
    socket: PathBuf,
    bind_addr: String,
    relay: bool,
}

fn usage() -> String {
    "usage: airdeskd-fabric --socket <daemon socket> [--bind-addr <ip:port>] [--relay]".to_string()
}

fn parse_args() -> Result<Options, String> {
    let mut options = Options {
        socket: PathBuf::from("/var/run/airdeskd.sock"),
        bind_addr: "0.0.0.0:0".to_string(),
        relay: false,
    };
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--socket" => {
                options.socket = args.next().ok_or_else(|| "--socket needs a path".to_string())?.into();
            }
            "--bind-addr" => {
                options.bind_addr = args.next().ok_or_else(|| "--bind-addr needs a value".to_string())?;
            }
            "--relay" => options.relay = true,
            "--help" | "-h" => return Err(usage()),
            other => return Err(format!("unknown argument: {other}\n{}", usage())),
        }
    }
    Ok(options)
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
    let bridge = FabricBridge::new(move || UnixStream::connect(&socket));
    let endpoint = match airdeskd::fabric::bind_bridge_endpoint(&options.bind_addr, options.relay).await {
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
