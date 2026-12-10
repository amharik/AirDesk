use std::collections::{HashMap, HashSet};
use std::fmt;
use std::sync::Mutex;

use iroh::{PublicKey, Signature};

use crate::lease::CAPABILITY_URI;

pub const MAX_TERMINAL_GRANT_BYTES: usize = 8_192;
const TOKEN_PREFIX: &str = "cose1.";
const COSE_EDDSA_PROTECTED_HEADER: &[u8] = &[0xa1, 0x01, 0x27];
const SUPPORTED_OPERATIONS: [&str; 4] = ["attach", "write", "resize", "detach"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TerminalGrantClaims {
    pub issuer: String,
    pub requester: String,
    pub audience: String,
    pub grant_id: String,
    pub capability_uri: String,
    pub operations: HashSet<String>,
    pub not_before_ms: u64,
    pub expires_at_ms: u64,
    pub epoch_id: u64,
    pub workspace_id: String,
    pub application_id: String,
    pub session_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TerminalGrantError {
    InvalidToken,
    InvalidClaims(&'static str),
    UnsupportedAlgorithm,
    UnknownIssuer,
    InvalidSignature,
    RequesterMismatch,
    AudienceMismatch,
    SessionMismatch,
    OperationNotGranted,
    NotYetValid,
    Expired,
    GrantIdCollision,
}

impl fmt::Display for TerminalGrantError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidToken => write!(formatter, "TerminalGrantDenied: malformed COSE_Sign1 grant"),
            Self::InvalidClaims(field) => write!(formatter, "TerminalGrantDenied: invalid {field} claim"),
            Self::UnsupportedAlgorithm => write!(formatter, "TerminalGrantDenied: only Ed25519 grants are supported"),
            Self::UnknownIssuer => write!(formatter, "TerminalGrantDenied: grant issuer is not trusted"),
            Self::InvalidSignature => write!(formatter, "TerminalGrantDenied: grant signature is invalid"),
            Self::RequesterMismatch => write!(formatter, "TerminalGrantDenied: grant requester does not match the authenticated peer"),
            Self::AudienceMismatch => write!(formatter, "TerminalGrantDenied: grant audience does not match this provider"),
            Self::SessionMismatch => write!(formatter, "TerminalGrantDenied: grant session does not match the terminal frame"),
            Self::OperationNotGranted => write!(formatter, "TerminalGrantDenied: grant does not allow this operation"),
            Self::NotYetValid => write!(formatter, "TerminalGrantDenied: grant is not yet valid"),
            Self::Expired => write!(formatter, "TerminalGrantDenied: grant has expired"),
            Self::GrantIdCollision => write!(formatter, "TerminalGrantDenied: grant id was reused with different claims"),
        }
    }
}

impl std::error::Error for TerminalGrantError {}

pub struct TerminalGrantVerifier {
    issuer_device_id: String,
    issuer_public_key: [u8; 32],
    accepted_grants: Mutex<HashMap<String, Vec<u8>>>,
}

impl TerminalGrantVerifier {
    pub fn new(issuer_device_id: impl Into<String>, issuer_public_key: [u8; 32]) -> Self {
        Self {
            issuer_device_id: issuer_device_id.into(),
            issuer_public_key,
            accepted_grants: Mutex::new(HashMap::new()),
        }
    }

    pub fn verify(
        &self,
        token: &[u8],
        caller_device_id: &str,
        session_id: &str,
        operation: &str,
        now_ms: u64,
    ) -> Result<TerminalGrantClaims, TerminalGrantError> {
        let (protected, payload, signature) = parse_cose_sign1(token)?;
        if protected != COSE_EDDSA_PROTECTED_HEADER {
            return Err(TerminalGrantError::UnsupportedAlgorithm);
        }
        let public_key = PublicKey::from_bytes(&self.issuer_public_key)
            .map_err(|_| TerminalGrantError::UnknownIssuer)?;
        let signature_bytes: [u8; 64] = signature
            .as_slice()
            .try_into()
            .map_err(|_| TerminalGrantError::InvalidSignature)?;
        let signature = Signature::from_bytes(&signature_bytes);
        let structure = signature_structure(&protected, &payload);
        public_key
            .verify(&structure, &signature)
            .map_err(|_| TerminalGrantError::InvalidSignature)?;

        let claims = parse_claims(&payload)?;
        if claims.issuer != self.issuer_device_id {
            return Err(TerminalGrantError::UnknownIssuer);
        }
        if claims.audience != self.issuer_device_id {
            return Err(TerminalGrantError::AudienceMismatch);
        }
        if claims.requester != caller_device_id {
            return Err(TerminalGrantError::RequesterMismatch);
        }
        if claims.session_id != session_id {
            return Err(TerminalGrantError::SessionMismatch);
        }
        if claims.not_before_ms > now_ms {
            return Err(TerminalGrantError::NotYetValid);
        }
        if claims.expires_at_ms <= now_ms {
            return Err(TerminalGrantError::Expired);
        }
        if !claims.operations.contains(operation) {
            return Err(TerminalGrantError::OperationNotGranted);
        }

        let mut accepted = self.accepted_grants.lock().unwrap();
        match accepted.get(&claims.grant_id) {
            Some(previous) if previous != token => return Err(TerminalGrantError::GrantIdCollision),
            Some(_) => {}
            None => {
                accepted.insert(claims.grant_id.clone(), token.to_vec());
            }
        }
        Ok(claims)
    }
}

pub fn token_from_lease_id(value: &str) -> Result<Vec<u8>, TerminalGrantError> {
    let encoded = value
        .strip_prefix(TOKEN_PREFIX)
        .ok_or(TerminalGrantError::InvalidToken)?;
    let decoded = decode_base64_url(encoded)?;
    if decoded.is_empty() || decoded.len() > MAX_TERMINAL_GRANT_BYTES {
        return Err(TerminalGrantError::InvalidToken);
    }
    Ok(decoded)
}

pub fn lease_id_for_token(token: &[u8]) -> String {
    format!("{TOKEN_PREFIX}{}", encode_base64_url(token))
}

fn parse_cose_sign1(token: &[u8]) -> Result<(Vec<u8>, Vec<u8>, Vec<u8>), TerminalGrantError> {
    if token.is_empty() || token.len() > MAX_TERMINAL_GRANT_BYTES {
        return Err(TerminalGrantError::InvalidToken);
    }
    let mut reader = CborReader::new(token);
    if reader.read_byte()? != 0xd2 || reader.read_array_len()? != 4 {
        return Err(TerminalGrantError::InvalidToken);
    }
    let protected = reader.read_bytes()?;
    if reader.read_map_len()? != 0 {
        return Err(TerminalGrantError::InvalidToken);
    }
    let payload = reader.read_bytes()?;
    let signature = reader.read_bytes()?;
    if !reader.is_finished() || signature.len() != 64 {
        return Err(TerminalGrantError::InvalidToken);
    }
    Ok((protected, payload, signature))
}

fn parse_claims(payload: &[u8]) -> Result<TerminalGrantClaims, TerminalGrantError> {
    let mut reader = CborReader::new(payload);
    let count = reader.read_map_len()?;
    if count != 12 {
        return Err(TerminalGrantError::InvalidToken);
    }
    let mut seen = HashSet::new();
    let mut issuer = None;
    let mut requester = None;
    let mut audience = None;
    let mut grant_id = None;
    let mut capability_uri = None;
    let mut operations = None;
    let mut not_before_ms = None;
    let mut expires_at_ms = None;
    let mut epoch_id = None;
    let mut workspace_id = None;
    let mut application_id = None;
    let mut session_id = None;

    for _ in 0..count {
        let key = reader.read_text()?;
        if !seen.insert(key.clone()) {
            return Err(TerminalGrantError::InvalidToken);
        }
        match key.as_str() {
            "iss" => issuer = Some(reader.read_text()?),
            "sub" => requester = Some(reader.read_text()?),
            "aud" => audience = Some(reader.read_text()?),
            "jti" => grant_id = Some(reader.read_text()?),
            "cap_uri" => capability_uri = Some(reader.read_text()?),
            "op" => {
                let length = reader.read_array_len()?;
                if length == 0 || length > SUPPORTED_OPERATIONS.len() {
                    return Err(TerminalGrantError::InvalidClaims("op"));
                }
                let mut parsed = HashSet::new();
                for _ in 0..length {
                    let operation = reader.read_text()?;
                    if !SUPPORTED_OPERATIONS.contains(&operation.as_str())
                        || !parsed.insert(operation)
                    {
                        return Err(TerminalGrantError::InvalidClaims("op"));
                    }
                }
                operations = Some(parsed);
            }
            "nbf" => not_before_ms = Some(reader.read_uint()?),
            "exp" => expires_at_ms = Some(reader.read_uint()?),
            "epoch_id" => epoch_id = Some(reader.read_uint()?),
            "workspace_id" => workspace_id = Some(reader.read_text()?),
            "application_id" => application_id = Some(reader.read_text()?),
            "session_id" => session_id = Some(reader.read_text()?),
            _ => return Err(TerminalGrantError::InvalidToken),
        }
    }
    if !reader.is_finished() {
        return Err(TerminalGrantError::InvalidToken);
    }
    let claims = TerminalGrantClaims {
        issuer: issuer.ok_or(TerminalGrantError::InvalidToken)?,
        requester: requester.ok_or(TerminalGrantError::InvalidToken)?,
        audience: audience.ok_or(TerminalGrantError::InvalidToken)?,
        grant_id: grant_id.ok_or(TerminalGrantError::InvalidToken)?,
        capability_uri: capability_uri.ok_or(TerminalGrantError::InvalidToken)?,
        operations: operations.ok_or(TerminalGrantError::InvalidToken)?,
        not_before_ms: not_before_ms.ok_or(TerminalGrantError::InvalidToken)?,
        expires_at_ms: expires_at_ms.ok_or(TerminalGrantError::InvalidToken)?,
        epoch_id: epoch_id.ok_or(TerminalGrantError::InvalidToken)?,
        workspace_id: workspace_id.ok_or(TerminalGrantError::InvalidToken)?,
        application_id: application_id.ok_or(TerminalGrantError::InvalidToken)?,
        session_id: session_id.ok_or(TerminalGrantError::InvalidToken)?,
    };
    for (field, value) in [
        ("iss", claims.issuer.as_str()),
        ("sub", claims.requester.as_str()),
        ("aud", claims.audience.as_str()),
        ("jti", claims.grant_id.as_str()),
        ("workspace_id", claims.workspace_id.as_str()),
        ("application_id", claims.application_id.as_str()),
        ("session_id", claims.session_id.as_str()),
    ] {
        if value.is_empty() || value.len() > 256 || value.contains('\0') {
            return Err(TerminalGrantError::InvalidClaims(field));
        }
    }
    if claims.capability_uri != CAPABILITY_URI || claims.expires_at_ms <= claims.not_before_ms {
        return Err(TerminalGrantError::InvalidClaims("scope or validity"));
    }
    Ok(claims)
}

fn signature_structure(protected: &[u8], payload: &[u8]) -> Vec<u8> {
    let mut output = Vec::new();
    encode_head(4, 4, &mut output);
    encode_text("Signature1", &mut output);
    encode_bytes(protected, &mut output);
    encode_bytes(&[], &mut output);
    encode_bytes(payload, &mut output);
    output
}

fn encode_head(major: u8, value: u64, output: &mut Vec<u8>) {
    let prefix = major << 5;
    if value < 24 {
        output.push(prefix | value as u8);
    } else if value <= u8::MAX as u64 {
        output.extend_from_slice(&[prefix | 24, value as u8]);
    } else if value <= u16::MAX as u64 {
        output.push(prefix | 25);
        output.extend_from_slice(&(value as u16).to_be_bytes());
    } else if value <= u32::MAX as u64 {
        output.push(prefix | 26);
        output.extend_from_slice(&(value as u32).to_be_bytes());
    } else {
        output.push(prefix | 27);
        output.extend_from_slice(&value.to_be_bytes());
    }
}

fn encode_text(value: &str, output: &mut Vec<u8>) {
    encode_head(3, value.len() as u64, output);
    output.extend_from_slice(value.as_bytes());
}

fn encode_bytes(value: &[u8], output: &mut Vec<u8>) {
    encode_head(2, value.len() as u64, output);
    output.extend_from_slice(value);
}

struct CborReader<'a> {
    bytes: &'a [u8],
    offset: usize,
}

impl<'a> CborReader<'a> {
    fn new(bytes: &'a [u8]) -> Self {
        Self { bytes, offset: 0 }
    }

    fn is_finished(&self) -> bool {
        self.offset == self.bytes.len()
    }

    fn read_byte(&mut self) -> Result<u8, TerminalGrantError> {
        let value = *self.bytes.get(self.offset).ok_or(TerminalGrantError::InvalidToken)?;
        self.offset += 1;
        Ok(value)
    }

    fn read_head(&mut self, expected_major: u8) -> Result<u64, TerminalGrantError> {
        let head = self.read_byte()?;
        if head >> 5 != expected_major {
            return Err(TerminalGrantError::InvalidToken);
        }
        let additional = head & 0x1f;
        let value = match additional {
            value @ 0..=23 => value as u64,
            24 => self.read_byte()? as u64,
            25 => u16::from_be_bytes(self.read_exact::<2>()?) as u64,
            26 => u32::from_be_bytes(self.read_exact::<4>()?) as u64,
            27 => u64::from_be_bytes(self.read_exact::<8>()?),
            _ => return Err(TerminalGrantError::InvalidToken),
        };
        if (additional == 24 && value < 24)
            || (additional == 25 && value <= u8::MAX as u64)
            || (additional == 26 && value <= u16::MAX as u64)
            || (additional == 27 && value <= u32::MAX as u64)
        {
            return Err(TerminalGrantError::InvalidToken);
        }
        Ok(value)
    }

    fn read_exact<const N: usize>(&mut self) -> Result<[u8; N], TerminalGrantError> {
        let end = self.offset.checked_add(N).ok_or(TerminalGrantError::InvalidToken)?;
        let bytes = self.bytes.get(self.offset..end).ok_or(TerminalGrantError::InvalidToken)?;
        self.offset = end;
        bytes.try_into().map_err(|_| TerminalGrantError::InvalidToken)
    }

    fn read_array_len(&mut self) -> Result<usize, TerminalGrantError> {
        usize::try_from(self.read_head(4)?).map_err(|_| TerminalGrantError::InvalidToken)
    }

    fn read_map_len(&mut self) -> Result<usize, TerminalGrantError> {
        usize::try_from(self.read_head(5)?).map_err(|_| TerminalGrantError::InvalidToken)
    }

    fn read_bytes(&mut self) -> Result<Vec<u8>, TerminalGrantError> {
        let length = usize::try_from(self.read_head(2)?).map_err(|_| TerminalGrantError::InvalidToken)?;
        let end = self.offset.checked_add(length).ok_or(TerminalGrantError::InvalidToken)?;
        let bytes = self.bytes.get(self.offset..end).ok_or(TerminalGrantError::InvalidToken)?.to_vec();
        self.offset = end;
        Ok(bytes)
    }

    fn read_text(&mut self) -> Result<String, TerminalGrantError> {
        let length = usize::try_from(self.read_head(3)?).map_err(|_| TerminalGrantError::InvalidToken)?;
        if length > 256 {
            return Err(TerminalGrantError::InvalidToken);
        }
        let end = self.offset.checked_add(length).ok_or(TerminalGrantError::InvalidToken)?;
        let value = std::str::from_utf8(self.bytes.get(self.offset..end).ok_or(TerminalGrantError::InvalidToken)?)
            .map_err(|_| TerminalGrantError::InvalidToken)?
            .to_string();
        self.offset = end;
        Ok(value)
    }

    fn read_uint(&mut self) -> Result<u64, TerminalGrantError> {
        self.read_head(0)
    }
}

fn decode_base64_url(input: &str) -> Result<Vec<u8>, TerminalGrantError> {
    if input.is_empty() || input.len() > MAX_TERMINAL_GRANT_BYTES * 2 {
        return Err(TerminalGrantError::InvalidToken);
    }
    let mut output = Vec::with_capacity(input.len() * 3 / 4);
    let mut accumulator = 0u32;
    let mut bits = 0u8;
    for byte in input.bytes() {
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'-' => 62,
            b'_' => 63,
            _ => return Err(TerminalGrantError::InvalidToken),
        };
        accumulator = (accumulator << 6) | u32::from(value);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            output.push((accumulator >> bits) as u8);
            accumulator &= (1u32 << bits).wrapping_sub(1);
        }
    }
    if bits >= 6 || accumulator != 0 {
        return Err(TerminalGrantError::InvalidToken);
    }
    Ok(output)
}

fn encode_base64_url(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut output = String::with_capacity((input.len() * 4 + 2) / 3);
    let mut index = 0;
    while index + 3 <= input.len() {
        let value = (u32::from(input[index]) << 16)
            | (u32::from(input[index + 1]) << 8)
            | u32::from(input[index + 2]);
        output.push(TABLE[((value >> 18) & 63) as usize] as char);
        output.push(TABLE[((value >> 12) & 63) as usize] as char);
        output.push(TABLE[((value >> 6) & 63) as usize] as char);
        output.push(TABLE[(value & 63) as usize] as char);
        index += 3;
    }
    match input.len() - index {
        1 => {
            let value = u32::from(input[index]) << 16;
            output.push(TABLE[((value >> 18) & 63) as usize] as char);
            output.push(TABLE[((value >> 12) & 63) as usize] as char);
        }
        2 => {
            let value = (u32::from(input[index]) << 16) | (u32::from(input[index + 1]) << 8);
            output.push(TABLE[((value >> 18) & 63) as usize] as char);
            output.push(TABLE[((value >> 12) & 63) as usize] as char);
            output.push(TABLE[((value >> 6) & 63) as usize] as char);
        }
        _ => {}
    }
    output
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use iroh::SecretKey;

    use super::{
        encode_base64_url, encode_head, encode_text, lease_id_for_token, signature_structure,
        token_from_lease_id, TerminalGrantClaims, TerminalGrantError, TerminalGrantVerifier,
        COSE_EDDSA_PROTECTED_HEADER,
    };

    const HOST: &str = "ad-device:host";
    const REQUESTER: &str = "ad-device:requester";

    fn claims() -> TerminalGrantClaims {
        TerminalGrantClaims {
            issuer: HOST.to_string(),
            requester: REQUESTER.to_string(),
            audience: HOST.to_string(),
            grant_id: "grant-1".to_string(),
            capability_uri: "airdesk://pty/spawn".to_string(),
            operations: ["attach", "write", "resize", "detach"]
                .into_iter()
                .map(str::to_string)
                .collect::<HashSet<_>>(),
            not_before_ms: 900,
            expires_at_ms: 2_000,
            epoch_id: 7,
            workspace_id: "workspace-1".to_string(),
            application_id: "wanix".to_string(),
            session_id: "term-requester".to_string(),
        }
    }

    fn signed_token(secret: &SecretKey, claims: &TerminalGrantClaims) -> Vec<u8> {
        let mut payload = Vec::new();
        encode_head(5, 12, &mut payload);
        for (key, value) in [
            ("iss", claims.issuer.as_str()),
            ("sub", claims.requester.as_str()),
            ("aud", claims.audience.as_str()),
            ("jti", claims.grant_id.as_str()),
            ("cap_uri", claims.capability_uri.as_str()),
        ] {
            encode_text(key, &mut payload);
            encode_text(value, &mut payload);
        }
        encode_text("op", &mut payload);
        encode_head(4, claims.operations.len() as u64, &mut payload);
        let mut operations = claims.operations.iter().collect::<Vec<_>>();
        operations.sort();
        for operation in operations {
            encode_text(operation, &mut payload);
        }
        encode_text("nbf", &mut payload);
        encode_head(0, claims.not_before_ms, &mut payload);
        encode_text("exp", &mut payload);
        encode_head(0, claims.expires_at_ms, &mut payload);
        encode_text("epoch_id", &mut payload);
        encode_head(0, claims.epoch_id, &mut payload);
        encode_text("workspace_id", &mut payload);
        encode_text(&claims.workspace_id, &mut payload);
        encode_text("application_id", &mut payload);
        encode_text(&claims.application_id, &mut payload);
        encode_text("session_id", &mut payload);
        encode_text(&claims.session_id, &mut payload);

        let signature = secret.sign(&signature_structure(COSE_EDDSA_PROTECTED_HEADER, &payload));
        let mut token = vec![0xd2, 0x84];
        encode_head(2, COSE_EDDSA_PROTECTED_HEADER.len() as u64, &mut token);
        token.extend_from_slice(COSE_EDDSA_PROTECTED_HEADER);
        token.push(0xa0);
        encode_head(2, payload.len() as u64, &mut token);
        token.extend_from_slice(&payload);
        encode_head(2, signature.to_bytes().len() as u64, &mut token);
        token.extend_from_slice(&signature.to_bytes());
        token
    }

    fn verifier(secret: &SecretKey) -> TerminalGrantVerifier {
        TerminalGrantVerifier::new(HOST, *secret.public().as_bytes())
    }

    #[test]
    fn signed_token_lease_id_round_trips_without_padding() {
        let token = [0xd2, 0x84, 0x43, 0xa1, 0x01, 0x27];
        let encoded = lease_id_for_token(&token);
        assert!(encoded.starts_with("cose1."));
        assert!(!encoded.contains('='));
        assert_eq!(token_from_lease_id(&encoded).unwrap(), token);
        assert_eq!(encode_base64_url(&[0xff, 0xee]), "_-4");
    }

    #[test]
    fn verifies_host_signed_scope_and_authenticated_requester() {
        let secret = SecretKey::from_bytes([7; 32]);
        let token = signed_token(&secret, &claims());
        let verified = verifier(&secret)
            .verify(&token, REQUESTER, "term-requester", "write", 1_000)
            .unwrap();
        assert_eq!(verified.workspace_id, "workspace-1");
        assert_eq!(verified.application_id, "wanix");
    }

    #[test]
    fn rejects_invalid_signatures_unknown_issuers_expiry_and_scope_widening() {
        let secret = SecretKey::from_bytes([7; 32]);
        let token = signed_token(&secret, &claims());
        let mut bad_signature = token.clone();
        *bad_signature.last_mut().unwrap() ^= 1;
        assert_eq!(
            verifier(&secret).verify(&bad_signature, REQUESTER, "term-requester", "write", 1_000),
            Err(TerminalGrantError::InvalidSignature)
        );
        assert_eq!(
            verifier(&secret).verify(&token, "unpaired-device", "term-requester", "write", 1_000),
            Err(TerminalGrantError::RequesterMismatch)
        );
        assert_eq!(
            verifier(&secret).verify(&token, REQUESTER, "term-other", "write", 1_000),
            Err(TerminalGrantError::SessionMismatch)
        );
        assert_eq!(
            verifier(&secret).verify(&token, REQUESTER, "term-requester", "write", 2_000),
            Err(TerminalGrantError::Expired)
        );
        assert_eq!(
            verifier(&secret).verify(&token, REQUESTER, "term-requester", "spawn", 1_000),
            Err(TerminalGrantError::OperationNotGranted)
        );
        let mut widened = claims();
        widened.operations.insert("admin".to_string());
        assert_eq!(
            verifier(&secret).verify(
                &signed_token(&secret, &widened),
                REQUESTER,
                "term-requester",
                "write",
                1_000
            ),
            Err(TerminalGrantError::InvalidClaims("op"))
        );
    }

    #[test]
    fn rejects_unknown_issuer_key_and_grant_id_reuse() {
        let secret = SecretKey::from_bytes([7; 32]);
        let other_secret = SecretKey::from_bytes([8; 32]);
        let token = signed_token(&secret, &claims());
        assert_eq!(
            verifier(&other_secret).verify(&token, REQUESTER, "term-requester", "write", 1_000),
            Err(TerminalGrantError::InvalidSignature)
        );
        let mut unknown_issuer_claims = claims();
        unknown_issuer_claims.issuer = "ad-device:unknown".to_string();
        assert_eq!(
            verifier(&secret).verify(
                &signed_token(&secret, &unknown_issuer_claims),
                REQUESTER,
                "term-requester",
                "write",
                1_000
            ),
            Err(TerminalGrantError::UnknownIssuer)
        );

        let verifier = verifier(&secret);
        verifier
            .verify(&token, REQUESTER, "term-requester", "write", 1_000)
            .unwrap();
        let mut reused_id = claims();
        reused_id.workspace_id = "workspace-2".to_string();
        let collision = signed_token(&secret, &reused_id);
        assert_eq!(
            verifier.verify(&collision, REQUESTER, "term-requester", "write", 1_000),
            Err(TerminalGrantError::GrantIdCollision)
        );
    }
}
