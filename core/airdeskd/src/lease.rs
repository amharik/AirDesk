use std::collections::{BTreeSet, HashMap};
use std::fmt;

pub const CAPABILITY_URI: &str = "airdesk://pty/spawn";
pub const MAX_LEASE_BYTES: usize = 128;
pub const MAX_URI_BYTES: usize = 256;
pub const MAX_OPERATIONS: usize = 16;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TerminalLease {
    pub lease_id: String,
    pub cap_uri: String,
    pub workspace_id: String,
    pub application_id: String,
    pub requester_device_id: String,
    pub session_id: String,
    pub operations: BTreeSet<String>,
    pub expires_at_ms: u64,
    pub revoked: bool,
}

impl TerminalLease {
    pub fn new(
        lease_id: impl Into<String>,
        workspace_id: impl Into<String>,
        application_id: impl Into<String>,
        requester_device_id: impl Into<String>,
        session_id: impl Into<String>,
        expires_at_ms: u64,
        operations: impl IntoIterator<Item = impl Into<String>>,
    ) -> Result<Self, LeaseError> {
        let lease = Self {
            lease_id: lease_id.into(),
            cap_uri: CAPABILITY_URI.to_string(),
            workspace_id: workspace_id.into(),
            application_id: application_id.into(),
            requester_device_id: requester_device_id.into(),
            session_id: session_id.into(),
            operations: operations.into_iter().map(Into::into).collect(),
            expires_at_ms,
            revoked: false,
        };
        lease.validate()?;
        Ok(lease)
    }

    fn validate(&self) -> Result<(), LeaseError> {
        validate_text(&self.lease_id, MAX_LEASE_BYTES, "lease id")?;
        if !self.cap_uri.starts_with("airdesk://") || self.cap_uri.len() > MAX_URI_BYTES {
            return Err(LeaseError::Invalid("capability URI"));
        }
        validate_text(&self.workspace_id, MAX_LEASE_BYTES, "workspace id")?;
        validate_text(&self.application_id, MAX_LEASE_BYTES, "application id")?;
        validate_text(
            &self.requester_device_id,
            MAX_LEASE_BYTES,
            "requester device id",
        )?;
        validate_text(&self.session_id, MAX_LEASE_BYTES, "session id")?;
        if self.expires_at_ms == 0 {
            return Err(LeaseError::Invalid("expiry"));
        }
        if self.operations.is_empty() || self.operations.len() > MAX_OPERATIONS {
            return Err(LeaseError::Invalid("operations"));
        }
        for operation in &self.operations {
            validate_text(operation, 32, "operation")?;
        }
        Ok(())
    }

    pub fn authorize(
        &self,
        operation: &str,
        session_id: &str,
        caller_device_id: &str,
        now_ms: u64,
    ) -> Result<(), LeaseError> {
        self.validate()?;
        if self.revoked {
            return Err(LeaseError::Revoked);
        }
        if self.expires_at_ms <= now_ms {
            return Err(LeaseError::Expired);
        }
        if self.cap_uri != CAPABILITY_URI {
            return Err(LeaseError::Scope);
        }
        if self.session_id != session_id {
            return Err(LeaseError::Scope);
        }
        if self.requester_device_id != caller_device_id {
            return Err(LeaseError::RequesterMismatch);
        }
        if !self.operations.contains(operation) {
            return Err(LeaseError::Operation(operation.to_string()));
        }
        Ok(())
    }
}

fn validate_text(value: &str, maximum: usize, field: &'static str) -> Result<(), LeaseError> {
    if value.is_empty() || value.len() > maximum || value.contains('\0') {
        return Err(LeaseError::Invalid(field));
    }
    Ok(())
}

#[derive(Debug, Clone, Default)]
pub struct LeaseRegistry {
    leases: HashMap<String, TerminalLease>,
}

impl LeaseRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn grant(&mut self, lease: TerminalLease) -> Result<(), LeaseError> {
        lease.validate()?;
        self.leases.insert(lease.lease_id.clone(), lease);
        Ok(())
    }

    pub fn revoke(&mut self, lease_id: &str, reason: &str) -> Result<(), LeaseError> {
        if reason.len() > 256 {
            return Err(LeaseError::Invalid("revocation reason"));
        }
        let lease = self.leases.get_mut(lease_id).ok_or(LeaseError::Unknown)?;
        lease.revoked = true;
        Ok(())
    }

    pub fn remove(&mut self, lease_id: &str) -> Option<TerminalLease> {
        self.leases.remove(lease_id)
    }

    pub fn authorize(
        &self,
        lease_id: Option<&str>,
        operation: &str,
        session_id: &str,
        caller_device_id: Option<&str>,
        now_ms: u64,
    ) -> Result<&TerminalLease, LeaseError> {
        let lease_id = lease_id
            .filter(|value| !value.is_empty())
            .ok_or(LeaseError::Missing)?;
        let caller_device_id = caller_device_id
            .filter(|value| !value.is_empty())
            .ok_or(LeaseError::Unauthenticated)?;
        let lease = self.leases.get(lease_id).ok_or(LeaseError::Unknown)?;
        lease.authorize(operation, session_id, caller_device_id, now_ms)?;
        Ok(lease)
    }

    pub fn from_records(text: &str) -> Result<Self, LeaseError> {
        let mut registry = Self::new();
        let mut version_seen = false;
        for (index, line) in text.lines().enumerate() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            if !version_seen {
                if line != "lease-v2" {
                    return Err(LeaseError::InvalidFormatVersion);
                }
                version_seen = true;
                continue;
            }
            let mut fields = HashMap::new();
            for part in line.split_whitespace() {
                let (key, value) = part.split_once('=').ok_or(LeaseError::Parse(index + 1))?;
                if fields.insert(key, value).is_some() {
                    return Err(LeaseError::Parse(index + 1));
                }
            }
            if fields.keys().any(|key| {
                !matches!(
                    *key,
                    "id" | "workspace"
                        | "application"
                        | "requester"
                        | "session"
                        | "operations"
                        | "expires_at"
                        | "revoked"
                        | "cap_uri"
                )
            }) {
                return Err(LeaseError::Parse(index + 1));
            }
            let required = |key: &str| {
                fields
                    .get(key)
                    .copied()
                    .filter(|value| !value.is_empty())
                    .ok_or(LeaseError::Parse(index + 1))
            };
            let operations = required("operations")?
                .split(',')
                .filter(|value| !value.is_empty())
                .collect::<Vec<_>>();
            let expires_at_ms = required("expires_at")?
                .parse::<u64>()
                .map_err(|_| LeaseError::Parse(index + 1))?;
            let revoked = match fields.get("revoked").copied() {
                None | Some("0") | Some("false") => false,
                Some("1") | Some("true") => true,
                Some(_) => return Err(LeaseError::Parse(index + 1)),
            };
            let lease_id = required("id")?;
            if registry.leases.contains_key(lease_id) {
                return Err(LeaseError::Duplicate);
            }
            let mut lease = TerminalLease::new(
                lease_id,
                required("workspace")?,
                required("application")?,
                required("requester")?,
                required("session")?,
                expires_at_ms,
                operations,
            )?;
            lease.cap_uri = fields
                .get("cap_uri")
                .copied()
                .unwrap_or(CAPABILITY_URI)
                .to_string();
            lease.revoked = revoked;
            registry.grant(lease)?;
        }
        if !version_seen {
            return Err(LeaseError::InvalidFormatVersion);
        }
        Ok(registry)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LeaseError {
    Missing,
    Unknown,
    Unauthenticated,
    RequesterMismatch,
    Revoked,
    Expired,
    Scope,
    Operation(String),
    Invalid(&'static str),
    InvalidFormatVersion,
    Duplicate,
    Parse(usize),
}

impl fmt::Display for LeaseError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Missing => write!(formatter, "LeaseDenied: a lease id is required"),
            Self::Unknown => write!(formatter, "LeaseDenied: the lease is not provisioned"),
            Self::Unauthenticated => {
                write!(formatter, "LeaseDenied: caller identity is required")
            }
            Self::RequesterMismatch => {
                write!(
                    formatter,
                    "LeaseDenied: caller does not match the requester"
                )
            }
            Self::Revoked => write!(formatter, "LeaseRevoked: the lease was revoked"),
            Self::Expired => write!(formatter, "LeaseExpired: the lease expired"),
            Self::Scope => write!(formatter, "LeaseDenied: the lease scope does not match"),
            Self::Operation(operation) => write!(
                formatter,
                "LeaseDenied: operation {operation} is not leased"
            ),
            Self::Invalid(field) => write!(formatter, "InvalidLease: {field}"),
            Self::InvalidFormatVersion => {
                write!(formatter, "InvalidLease: expected lease-v2 format")
            }
            Self::Duplicate => write!(formatter, "InvalidLease: duplicate lease id"),
            Self::Parse(line) => write!(formatter, "InvalidLease: parse error on line {line}"),
        }
    }
}

impl std::error::Error for LeaseError {}
