# Security model

AirDesk coordinates devices with different operating systems, permissions and trust levels. The security model must remain truthful about those differences.

## Identities

- **Workspace identity:** stable logical workspace; independent of devices and sessions.
- **User identity:** local personal identity initially; WebAuthn/FIDO2-backed user identity later.
- **Device identity:** long-lived key associated with a device.
- **Session identity:** credentials for one display or controller session.
- **Runtime identity:** provider instance identity; not a workspace identity.

Device keys use Ed25519 by default. WebCrypto/platform P-256 is a documented fallback. Private keys remain in platform secure storage where available. Current identity signatures and SPAKE2+-P-256 pairing are not post-quantum resistant.

Post-quantum key establishment and post-quantum authentication are separate migration tracks. The selected target for new key establishment is hybrid X25519 + ML-KEM-768 (the standardized X25519MLKEM768 group), while keeping AES-256-GCM for payload protection. A PQ KEM protects captured ciphertext against a future passive quantum attacker only when both endpoints negotiate it; it does not prevent active impersonation while device authentication remains Ed25519/P-256. Do not label a session post-quantum unless its negotiated group is observable and the application can enforce the required policy. Cross-platform support and current gaps are recorded in [post-quantum device transport research](../research/post-quantum-device-transport-and-grants.md).

User identity and device identity remain separate. A passkey or platform authenticator proves user presence/verification to a relying party; it does not establish device trust. A paired device does not prove a user's identity. User verification must be requested explicitly, and synced versus device-bound credentials are a policy input.

## Pairing and trust

Pairing establishes device trust. It does not grant:

- workspace ownership;
- workspace membership;
- collaboration rights;
- optional capability access;
- display or controller authority.

Discovery is not trust. A discovered device is untrusted until pairing succeeds.

PIN and QR pairing use RFC 9383 SPAKE2+ over P-256. The SPAKE2+ transcript is bound to the TLS 1.3 keying-material exporter with label `EXPORTER-AirDesk-Pairing-v1`, so an active relay that terminates two different TLS connections cannot complete pairing. The PIN is short-lived and rate-limited.

LAN WebTransport listeners use ephemeral ECDSA P-256 certificates valid for at most 14 days, rotating every 5 days with a 48-hour dual-hash overlap. Clients accept only advertised `serverCertificateHashes`.

## Capability authorization

Every sensitive operation requires an explicit capability lease. Authorization considers device trust, workspace, application, user consent, scope, expiry, platform permission and revocation state. Grants use compact `COSE_Sign1` tokens with attenuation claims and a delegation depth of at most 3.

Revocation is separate from disconnect. Disconnecting a device does not necessarily revoke it; revoking a device invalidates its trust and outstanding leases.

## Transport security

- Control and remote data require authenticated encryption.
- Loopback is not automatically trusted; local origin checks still apply.
- WebRTC DTLS fingerprints must be bound to authenticated device or session identity.
- Relay is an encrypted fallback, not a silent substitute for a failed direct path.
- Browser endpoints require secure contexts. Cross-origin isolation and `SharedArrayBuffer` are required only for the threaded Wanix profile; otherwise use the single-threaded profile.

## Coordinator

The coordinator may provide discovery assistance, rendezvous, signaling and encrypted relay. It must not:

- own workspace authority;
- hold user device private keys;
- silently read payload content;
- mint capability grants or leases;
- make a local workspace dependent on cloud connectivity.

## Application isolation

- Runtime providers enforce their own isolation.
- Capability access goes through the host ABI and leases.
- Browser endpoints run untrusted code and must not receive unrestricted host access.
- Remote execution requires explicit placement and authorization.
- Secrets must not be stored in workspace manifests or logs.

## Threats to test

- Cross-site WebSocket hijacking.
- Malicious QR/pairing payload.
- Replay of pairing or revocation messages.
- Stolen device key.
- Forged capability lease.
- Stale revocation acceptance.
- Hosted browser endpoint impersonation.
- Cross-workspace controller reuse.
- Relay traffic analysis and unauthorized payload access.
