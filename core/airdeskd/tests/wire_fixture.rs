use std::fs;
use std::path::Path;

use airdeskd::frame::{TerminalFrame, TerminalFrameType};

const FIXTURE_PATH: &str = "../../protocol/fixtures/adfp/terminal-frames-v1.json";

fn fixture_hexes() -> Vec<(String, Vec<u8>)> {
    let text = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join(FIXTURE_PATH))
        .expect("read terminal frames fixture");
    let mut frames = Vec::new();
    let mut rest = text.as_str();
    while let Some(marker) = rest.find("\"hex\": \"") {
        rest = &rest[marker + 8..];
        let end = rest.find('"').expect("unterminated hex value");
        let hex = &rest[..end];
        let bytes = (0..hex.len())
            .step_by(2)
            .map(|index| u8::from_str_radix(&hex[index..index + 2], 16))
            .collect::<Result<Vec<u8>, _>>()
            .expect("valid hex");
        frames.push((hex.to_string(), bytes));
        rest = &rest[end + 1..];
    }
    assert_eq!(frames.len(), 3, "fixture must carry three frames");
    frames
}

fn decode_frame(bytes: &[u8]) -> TerminalFrame {
    let mut cursor = std::io::Cursor::new(bytes);
    TerminalFrame::read_from(&mut cursor).expect("decode fixture frame")
}

#[test]
fn terminal_wire_fixture_round_trips() {
    let frames = fixture_hexes();

    let attach = decode_frame(&frames[0].1);
    assert_eq!(attach.frame_type, TerminalFrameType::Attach);
    assert_eq!(attach.session_id, "sess-fixture");
    assert_eq!(attach.client_id.as_deref(), Some("client-fixture"));
    assert_eq!(attach.lease_id.as_deref(), Some("lease-fixture"));
    assert_eq!(attach.replay_from_sequence, 7);

    let attached = decode_frame(&frames[1].1);
    assert_eq!(attached.frame_type, TerminalFrameType::Attached);
    assert_eq!(attached.oldest_sequence, 5);
    assert_eq!(attached.sequence, 6);
    assert!(!attached.truncated);

    let data = decode_frame(&frames[2].1);
    assert_eq!(data.frame_type, TerminalFrameType::Data);
    assert_eq!(data.sequence, 6);
    assert_eq!(data.data, b"airdesk-wire-fixture".to_vec());

    for (hex, bytes) in &frames {
        let decoded = decode_frame(bytes);
        let mut encoded = Vec::new();
        decoded.write_to(&mut encoded).expect("re-encode frame");
        assert_eq!(
            &encoded, bytes,
            "re-encoded bytes for {hex} drifted from the committed fixture"
        );
    }
}
