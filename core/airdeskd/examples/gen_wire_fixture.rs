use std::fs;
use std::path::Path;

use airdeskd::frame::TerminalFrame;

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn prefixed(frame: &TerminalFrame) -> String {
    let mut buffer = Vec::new();
    frame.write_to(&mut buffer).expect("encode frame");
    hex(&buffer)
}

fn main() {
    let attach = TerminalFrame::attach("sess-fixture", "client-fixture", "lease-fixture", 7);
    let attached = TerminalFrame::attached("sess-fixture", "client-fixture", 5, 6, false);
    let data = TerminalFrame::data(
        "sess-fixture",
        "client-fixture",
        6,
        b"airdesk-wire-fixture".to_vec(),
    );
    let json = format!(
        "{{\n  \"name\": \"terminal-frames-v1\",\n  \"wireFormat\": \"u32 big-endian length prefix followed by an ADFP envelope with file identifier ADEN carrying a TerminalMessage (version 1)\",\n  \"generatedBy\": \"core/airdeskd examples/gen_wire_fixture.rs\",\n  \"frames\": [\n    {{ \"type\": \"attach\", \"hex\": \"{}\" }},\n    {{ \"type\": \"attached\", \"hex\": \"{}\" }},\n    {{ \"type\": \"data\", \"hex\": \"{}\" }}\n  ]\n}}\n",
        prefixed(&attach),
        prefixed(&attached),
        prefixed(&data)
    );
    let path = Path::new("../../protocol/fixtures/adfp/terminal-frames-v1.json");
    fs::write(path, json).expect("write fixture");
    println!("wrote {}", path.display());
}
