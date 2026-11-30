use std::fmt;

use crate::fb::EventType;

pub const HEADER_BYTES: usize = 32;
const POINTER_BYTES: usize = 44;
const SCROLL_BYTES: usize = 40;
const VERSION: u8 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PackedError {
    InvalidLength,
    InvalidMagic,
    UnsupportedVersion,
    UnsupportedFlags,
    UnsupportedEvent,
    InvalidCoordinates,
    InvalidButton,
    InvalidClickCount,
    InvalidDelta,
    InvalidTimestamp,
    InvalidSession,
}

impl fmt::Display for PackedError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{self:?}")
    }
}

impl std::error::Error for PackedError {}

#[derive(Debug, Clone, PartialEq)]
pub struct PackedFrame {
    pub kind: EventType,
    pub generation: u32,
    pub seq: u32,
    pub timestamp: u64,
    pub session_tag: u64,
    pub x: Option<f32>,
    pub y: Option<f32>,
    pub button: Option<u8>,
    pub click_count: Option<u8>,
    pub dx: Option<f32>,
    pub dy: Option<f32>,
}

impl PackedFrame {
    pub fn session_tag(session_id: &str) -> Result<u64, PackedError> {
        if session_id.is_empty() || session_id.len() > 64 {
            return Err(PackedError::InvalidSession);
        }
        let mut hash = 0xcbf2_9ce4_8422_2325_u64;
        for byte in session_id.bytes() {
            hash ^= u64::from(byte);
            hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
        }
        Ok(hash)
    }

    pub fn encode(&self) -> Result<Vec<u8>, PackedError> {
        let kind = self.kind.0;
        if kind > 5 {
            return Err(PackedError::UnsupportedEvent);
        }
        if self.timestamp == 0 {
            return Err(PackedError::InvalidTimestamp);
        }

        let length = match kind {
            0..=3 => POINTER_BYTES,
            5 => SCROLL_BYTES,
            _ => HEADER_BYTES,
        };
        let mut data = Vec::with_capacity(length);
        data.extend_from_slice(&[0x41, 0x44, VERSION, kind, 0, 0, 0, 0]);
        data.extend_from_slice(&self.generation.to_le_bytes());
        data.extend_from_slice(&self.seq.to_le_bytes());
        data.extend_from_slice(&self.timestamp.to_le_bytes());
        data.extend_from_slice(&self.session_tag.to_le_bytes());

        if kind <= 3 {
            let x = normalized(self.x)?;
            let y = normalized(self.y)?;
            let button = self.button.ok_or(PackedError::InvalidButton)?;
            if button > 4 {
                return Err(PackedError::InvalidButton);
            }
            let click_count = self.click_count.ok_or(PackedError::InvalidClickCount)?;
            if !(1..=3).contains(&click_count) {
                return Err(PackedError::InvalidClickCount);
            }
            data.extend_from_slice(&x.to_bits().to_le_bytes());
            data.extend_from_slice(&y.to_bits().to_le_bytes());
            data.push(button);
            data.push(click_count);
            data.extend_from_slice(&[0, 0]);
        } else if kind == 5 {
            let dx = self.dx.ok_or(PackedError::InvalidDelta)?;
            let dy = self.dy.ok_or(PackedError::InvalidDelta)?;
            if !dx.is_finite() || !dy.is_finite() || dx.abs() > 20_000.0 || dy.abs() > 20_000.0 {
                return Err(PackedError::InvalidDelta);
            }
            data.extend_from_slice(&dx.to_bits().to_le_bytes());
            data.extend_from_slice(&dy.to_bits().to_le_bytes());
        }

        Ok(data)
    }

    pub fn decode(data: &[u8]) -> Result<Self, PackedError> {
        if data.len() < HEADER_BYTES {
            return Err(PackedError::InvalidLength);
        }
        if data[0] != 0x41 || data[1] != 0x44 {
            return Err(PackedError::InvalidMagic);
        }
        if data[2] != VERSION {
            return Err(PackedError::UnsupportedVersion);
        }
        if data[4..8] != [0, 0, 0, 0] {
            return Err(PackedError::UnsupportedFlags);
        }
        if data[3] > 5 {
            return Err(PackedError::UnsupportedEvent);
        }

        let timestamp = read_u64(data, 16);
        if timestamp == 0 {
            return Err(PackedError::InvalidTimestamp);
        }

        let mut frame = Self {
            kind: EventType(data[3]),
            generation: read_u32(data, 8),
            seq: read_u32(data, 12),
            timestamp,
            session_tag: read_u64(data, 24),
            x: None,
            y: None,
            button: None,
            click_count: None,
            dx: None,
            dy: None,
        };

        match data[3] {
            0..=3 => {
                if data.len() != POINTER_BYTES {
                    return Err(PackedError::InvalidLength);
                }
                let x = f32::from_bits(read_u32(data, 32));
                let y = f32::from_bits(read_u32(data, 36));
                if !x.is_finite()
                    || !y.is_finite()
                    || !(0.0..=1.0).contains(&x)
                    || !(0.0..=1.0).contains(&y)
                {
                    return Err(PackedError::InvalidCoordinates);
                }
                if data[40] > 4 {
                    return Err(PackedError::InvalidButton);
                }
                if !(1..=3).contains(&data[41]) || read_u16(data, 42) != 0 {
                    return Err(PackedError::InvalidClickCount);
                }
                frame.x = Some(x);
                frame.y = Some(y);
                frame.button = Some(data[40]);
                frame.click_count = Some(data[41]);
            }
            5 => {
                if data.len() != SCROLL_BYTES {
                    return Err(PackedError::InvalidLength);
                }
                let dx = f32::from_bits(read_u32(data, 32));
                let dy = f32::from_bits(read_u32(data, 36));
                if !dx.is_finite() || !dy.is_finite() || dx.abs() > 20_000.0 || dy.abs() > 20_000.0
                {
                    return Err(PackedError::InvalidDelta);
                }
                frame.dx = Some(dx);
                frame.dy = Some(dy);
            }
            _ => {
                if data.len() != HEADER_BYTES {
                    return Err(PackedError::InvalidLength);
                }
            }
        }

        Ok(frame)
    }
}

fn normalized(value: Option<f32>) -> Result<f32, PackedError> {
    match value {
        Some(value) if value.is_finite() && (0.0..=1.0).contains(&value) => Ok(value),
        _ => Err(PackedError::InvalidCoordinates),
    }
}

fn read_u16(data: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([data[offset], data[offset + 1]])
}

fn read_u32(data: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes(data[offset..offset + 4].try_into().unwrap())
}

fn read_u64(data: &[u8], offset: usize) -> u64 {
    u64::from_le_bytes(data[offset..offset + 8].try_into().unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fb::{
        envelope_buffer_has_identifier, root_as_envelope, ControlMessage, ControlMessageArgs,
        ControlType, Envelope, EnvelopeArgs, InputEvent, InputEventArgs, MessagePayload,
    };
    use crate::movement::MAGIC;
    use flatbuffers::FlatBufferBuilder;
    use serde_json::Value;

    fn hex(value: &str) -> Vec<u8> {
        (0..value.len())
            .step_by(2)
            .map(|index| u8::from_str_radix(&value[index..index + 2], 16).unwrap())
            .collect()
    }

    fn shared_fixtures() -> Vec<Value> {
        serde_json::from_str(include_str!(
            "../../../protocol/fixtures/packed-frames.json"
        ))
        .expect("shared packed frame fixtures parse")
    }

    fn fixture_named<'a>(fixtures: &'a [Value], name: &str) -> &'a Value {
        fixtures
            .iter()
            .find(|fixture| fixture["name"] == *name)
            .unwrap_or_else(|| panic!("missing fixture {name}"))
    }

    fn fixture_bytes(fixture: &Value) -> Vec<u8> {
        hex(fixture["hex"].as_str().expect("fixture hex"))
    }

    fn event_kind(name: &str) -> EventType {
        match name {
            "pointer_move" => EventType::pointer_move,
            "pointer_down" => EventType::pointer_down,
            "pointer_up" => EventType::pointer_up,
            "pointer_click" => EventType::pointer_click,
            "pointer_cancel" => EventType::pointer_cancel,
            "scroll" => EventType::scroll,
            other => panic!("unsupported fixture event kind {other}"),
        }
    }

    fn assert_optional_f32(value: Option<f32>, expected: &Value) {
        if expected.is_null() {
            assert_eq!(value, None);
        } else {
            assert_eq!(value.map(f64::from), expected.as_f64());
        }
    }

    fn assert_optional_u8(value: Option<u8>, expected: &Value) {
        if expected.is_null() {
            assert_eq!(value, None);
        } else {
            assert_eq!(
                value.map(u64::from),
                Some(expected.as_u64().expect("u8 fixture field"))
            );
        }
    }

    fn assert_matches_expected(frame: &PackedFrame, expected: &Value) {
        assert_eq!(
            frame.kind,
            event_kind(expected["kind"].as_str().expect("fixture kind"))
        );
        assert_eq!(
            frame.generation,
            u32::try_from(expected["generation"].as_u64().expect("generation")).unwrap()
        );
        assert_eq!(
            frame.seq,
            u32::try_from(expected["seq"].as_u64().expect("seq")).unwrap()
        );
        assert_eq!(
            frame.timestamp,
            expected["timestamp"]
                .as_str()
                .expect("timestamp")
                .parse::<u64>()
                .expect("timestamp digits")
        );
        assert_eq!(
            frame.session_tag,
            expected["sessionTag"]
                .as_str()
                .expect("sessionTag")
                .parse::<u64>()
                .expect("sessionTag digits")
        );
        assert_optional_f32(frame.x, &expected["x"]);
        assert_optional_f32(frame.y, &expected["y"]);
        assert_optional_f32(frame.dx, &expected["dx"]);
        assert_optional_f32(frame.dy, &expected["dy"]);
        assert_optional_u8(frame.button, &expected["button"]);
        assert_optional_u8(frame.click_count, &expected["clickCount"]);
    }

    #[test]
    fn session_tag_matches_shared_fixture() {
        let fixtures = shared_fixtures();
        let expected = fixture_named(&fixtures, "pointer-move")["expected"]["sessionTag"]
            .as_str()
            .expect("sessionTag")
            .parse::<u64>()
            .expect("sessionTag digits");
        assert_eq!(PackedFrame::session_tag("session-1"), Ok(expected));
    }

    #[test]
    fn pointer_fixture_decodes() {
        let fixtures = shared_fixtures();
        let fixture = fixture_named(&fixtures, "pointer-move");
        let frame = PackedFrame::decode(&fixture_bytes(fixture)).unwrap();
        assert_matches_expected(&frame, &fixture["expected"]);
    }

    #[test]
    fn fixtures_round_trip_byte_for_byte() {
        for fixture in shared_fixtures() {
            let bytes = fixture_bytes(&fixture);
            assert_eq!(
                PackedFrame::decode(&bytes).unwrap().encode().unwrap(),
                bytes
            );
        }
    }

    #[test]
    fn scroll_and_cancel_fixtures() {
        let fixtures = shared_fixtures();
        for name in ["scroll", "pointer-cancel"] {
            let fixture = fixture_named(&fixtures, name);
            let frame = PackedFrame::decode(&fixture_bytes(fixture)).unwrap();
            assert_matches_expected(&frame, &fixture["expected"]);
        }
    }

    #[test]
    fn malformed_frames_are_rejected() {
        let base = fixture_bytes(&shared_fixtures()[0]);
        let mut bad_magic = base.clone();
        bad_magic[0] = 0;
        assert_eq!(
            PackedFrame::decode(&bad_magic),
            Err(PackedError::InvalidMagic)
        );

        let mut bad_version = base.clone();
        bad_version[2] = 2;
        assert_eq!(
            PackedFrame::decode(&bad_version),
            Err(PackedError::UnsupportedVersion)
        );

        assert_eq!(
            PackedFrame::decode(&[0x41, 0x44]),
            Err(PackedError::InvalidLength)
        );
        assert_eq!(
            PackedFrame::session_tag(&"x".repeat(65)),
            Err(PackedError::InvalidSession)
        );
    }

    #[test]
    fn flatbuffer_control_envelope() {
        let mut builder = FlatBufferBuilder::new();
        let session = builder.create_string("session-1");
        let appearance = builder.create_string("light");
        let control = ControlMessage::create(
            &mut builder,
            &ControlMessageArgs {
                type_: ControlType::appearance,
                session_id: Some(session),
                generation: 7,
                seq: 2,
                timestamp: 1_700_000_000_123,
                appearance: Some(appearance),
                ..Default::default()
            },
        );
        let envelope = Envelope::create(
            &mut builder,
            &EnvelopeArgs {
                payload_type: MessagePayload::ControlMessage,
                payload: Some(control.as_union_value()),
                ..Default::default()
            },
        );
        builder.finish(envelope, Some("ADEN"));
        let decoded = flatbuffers::root::<Envelope>(builder.finished_data()).unwrap();

        assert_eq!(decoded.version(), 1);
        assert_eq!(decoded.payload_type(), MessagePayload::ControlMessage);
        let message = decoded.payload_as_control_message().unwrap();
        assert_eq!(message.type_(), ControlType::appearance);
        assert_eq!(message.session_id(), "session-1");
        assert_eq!(message.generation(), 7);
        assert_eq!(message.seq(), 2);
        assert_eq!(message.appearance(), Some("light"));
    }

    #[test]
    fn flatbuffer_corpus_never_starts_with_movement_magic() {
        let event_types = [
            EventType::pointer_move,
            EventType::pointer_down,
            EventType::pointer_up,
            EventType::pointer_click,
            EventType::pointer_cancel,
            EventType::scroll,
            EventType::key_down,
            EventType::key_up,
            EventType::text_input,
            EventType::focus_changed,
            EventType::viewport_changed,
        ];
        let control_types = [
            ControlType::ready,
            ControlType::ack,
            ControlType::viewport,
            ControlType::notice,
            ControlType::state,
            ControlType::error,
            ControlType::appearance,
            ControlType::action,
            ControlType::session_start,
            ControlType::session_end,
            ControlType::ping,
            ControlType::pong,
            ControlType::log,
        ];

        let mut corpus = Vec::new();
        for payload_length in [1, 64, 4096] {
            for event_type in event_types {
                corpus.push(input_envelope(event_type, payload_length));
            }
            for control_type in control_types {
                corpus.push(control_envelope(control_type, payload_length));
            }
        }

        for envelope in corpus {
            assert_ne!(envelope[0], MAGIC);
            assert!(envelope_buffer_has_identifier(&envelope));
            assert!(root_as_envelope(&envelope).is_ok());
        }
    }

    fn input_envelope(event_type: EventType, payload_length: usize) -> Vec<u8> {
        let mut builder = FlatBufferBuilder::new();
        let session = builder.create_string(&"s".repeat(64));
        let key = builder.create_string(&"k".repeat(64));
        let code = builder.create_string(&"c".repeat(64));
        let text = builder.create_string(&"x".repeat(payload_length));
        let target = builder.create_string(&"t".repeat(128));
        let input = InputEvent::create(
            &mut builder,
            &InputEventArgs {
                type_: event_type,
                session_id: Some(session),
                generation: u32::MAX,
                seq: u32::MAX,
                timestamp: u64::MAX,
                x: 0.5,
                y: 0.5,
                dx: 20_000.0,
                dy: -20_000.0,
                button: 4,
                click_count: 3,
                key: Some(key),
                code: Some(code),
                text: Some(text),
                width: 20_000.0,
                height: 20_000.0,
                target: Some(target),
                ..Default::default()
            },
        );
        let envelope = Envelope::create(
            &mut builder,
            &EnvelopeArgs {
                payload_type: MessagePayload::InputEvent,
                payload: Some(input.as_union_value()),
                ..Default::default()
            },
        );
        builder.finish(envelope, Some("ADEN"));
        builder.finished_data().to_vec()
    }

    fn control_envelope(control_type: ControlType, payload_length: usize) -> Vec<u8> {
        let mut builder = FlatBufferBuilder::new();
        let session = builder.create_string(&"s".repeat(64));
        let appearance = builder.create_string("light");
        let message = builder.create_string(&"m".repeat(payload_length));
        let action = builder.create_string(&"a".repeat(64));
        let code = builder.create_string(&"c".repeat(64));
        let control = ControlMessage::create(
            &mut builder,
            &ControlMessageArgs {
                type_: control_type,
                session_id: Some(session),
                generation: u32::MAX,
                seq: u32::MAX,
                timestamp: u64::MAX,
                appearance: Some(appearance),
                message: Some(message),
                action: Some(action),
                width: 20_000.0,
                height: 20_000.0,
                code: Some(code),
                ..Default::default()
            },
        );
        let envelope = Envelope::create(
            &mut builder,
            &EnvelopeArgs {
                payload_type: MessagePayload::ControlMessage,
                payload: Some(control.as_union_value()),
                ..Default::default()
            },
        );
        builder.finish(envelope, Some("ADEN"));
        builder.finished_data().to_vec()
    }
}
