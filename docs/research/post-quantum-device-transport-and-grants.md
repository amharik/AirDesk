# Post-quantum device transport and terminal grants

Updated: 2026-12-08

## Decision

Treat post-quantum key establishment and post-quantum authentication as separate security goals.

- Target hybrid key establishment: X25519 + ML-KEM-768 (`X25519MLKEM768`, IETF NamedGroup 4588), combined according to the applicable TLS/NIST specification. Preserve the classical component and existing AES-256-GCM payload encryption. Do not invent a custom combiner or substitute an obsolete Kyber draft group.
- Keep current Ed25519 device identities and EdDSA terminal-grant signatures for this SEC-03 tranche. Use an app-process Keychain-backed signer that emits signatures only; never pass or persist the signing seed in the Rust daemon or fabric messages. This preserves existing identity and COSE interoperability while separating grant custody from transport encryption.
- Do not claim that AirDesk is post-quantum today. The pinned Iroh FFI package and current browser application crypto do not provide a common, observable hybrid KEX across all peers. Do not enable PQ only in one Rust endpoint and imply the whole device fabric is covered.
- Stage universal PQ KEX behind an interoperable transport build and a negotiated-group diagnostic. PQ authentication requires a later versioned identity/grant migration to a standardized post-quantum signature (likely ML-DSA-65); this research does not authorize a partial or classical-or-PQ `either` signature rule.

The key-custody compromise is explicit: the existing CryptoKit Ed25519 key is a Keychain generic-password item and is loaded into the signing process to sign. The Mac app-side signer added in this tranche never exports its private representation to `airdeskd`; it is not a Secure Enclave non-exportable key. A stricter hardware-isolated key would require a separately versioned grant algorithm and matching daemon verifier.

## Why hybrid key establishment first

ML-KEM (FIPS 203) addresses confidentiality against a passive attacker who records ciphertext now and decrypts it with a future cryptographically relevant quantum computer. X25519 remains in the hybrid so the session also retains its established classical security. This is especially relevant to terminal contents, screen/input traffic and encrypted workspace sync.

A PQ KEX does not authenticate a peer. If an attacker can forge the existing Ed25519/P-256 device authentication or replace a pairing identity, that attacker can establish a fresh encrypted session with a legitimate device. Conversely, a later quantum break of an old signature does not by itself decrypt a previously recorded session. AirDesk therefore needs truthful, independent evidence for both negotiated KEX and authenticated device identity.

AES-256-GCM remains suitable as the symmetric payload cipher; the migration pressure is the asymmetric establishment and authorization around its keys, not replacing AES-GCM with a custom cipher.

## Cross-device support and current AirDesk gaps

| Area | Research finding | AirDesk consequence |
| --- | --- | --- |
| Standards | NIST FIPS 203 standardizes ML-KEM. NIST SP 800-227 describes approved hybrid KEMs/combiners. RFC 10024 registers `X25519MLKEM768` as a hybrid TLS 1.3 group. | Use the standardized group and combiner; keep classical fallback only while policy explicitly permits it. |
| Apple native networking | Apple documents hybrid TLS key exchange in iOS/iPadOS/macOS 26 and later. CryptoKit's ML-KEM and ML-DSA APIs are also 26-generation APIs. | The app supports older deployment targets and uses Iroh FFI; Apple URLSession/Network.framework behavior does not automatically upgrade Iroh's independent QUIC/TLS stack. |
| Android | Conscrypt provides ML-KEM and hybrid TLS support in recent releases, but the Android platform does not guarantee one Conscrypt version across all devices. | Runtime/provider feature detection is necessary; do not treat the Android OS version alone as evidence of PQ negotiation. |
| Browser | Browser TLS can negotiate PQ with a supporting server, but standard WebCrypto does not yet provide a portable ML-KEM API across browsers. | Browser TLS protects that TLS hop only. App-layer AD-PAIR-1 and workspace key wrapping remain classical until a portable implementation is available and tested. |
| Iroh | Iroh 1.4.1 documents PQ preference through AWS-LC, rustls `prefer-post-quantum`, an explicit `CryptoProvider`, and an ordered KEX group list. Its default `tls-ring` provider does not negotiate PQ. | `core/airdeskd` pins default-feature Iroh 1.4.1; iOS/macOS and Android consume separate Iroh FFI 1.2.0 artifacts with no provider-selection or negotiated-group API. No universal rollout is safe yet. |
| Pairing and identity | AD-PAIR-1 uses SPAKE2+ over P-256 with classical Ed25519/P-256 transcript signatures. Iroh endpoint identities are Ed25519. | PQ KEX alone does not make pairing or peer authentication PQ-resistant. Retain the current authentication checks and mark their quantum limitation accurately. |
| Workspace sync | Sync payloads use AES-GCM-256 with key grants/rotation. | Symmetric encryption remains; the open issue is key establishment and authenticating grants/rotations, not the AES-GCM envelope. |

## Exact Iroh 1.4.1 / FFI feasibility

The pinned endpoints do not currently share an observable PQ-capable configuration:

- `core/airdeskd/Cargo.toml` pins `iroh = 1.4.1` with defaults. `core/airdeskd/Cargo.lock` resolves `rustls 0.23.46` with `ring`, not AWS-LC. Iroh 1.4.1 defaults to `tls-ring`; its PQ route requires disabling defaults, enabling `tls-aws-lc-rs`, and directly configuring an AWS-LC `CryptoProvider` whose `kx_groups` put `X25519MLKEM768` first while retaining classical groups for relay/discovery compatibility. Rustls' `prefer-post-quantum` must also be enabled explicitly because Iroh disables rustls defaults. Preference is not enforcement: a classical peer negotiates classical X25519.
- The Swift and Kotlin peers use the prebuilt `IrohLib` / `iroh-android` 1.2.0 artifacts. Upstream iroh-ffi v1.2.0 declares default-feature Iroh 1.0.0 and exports no crypto-provider, TLS-policy, or negotiated-key-exchange-group controls. The exact binary internals were not inspected, but the published build configuration uses Iroh's ring default. The Rust daemon's group diagnostic cannot attest to these FFI peers.
- The research patch `research/iroh-ffi-1.4.patch` changes dependency versions but adds no AWS-LC feature or rustls provider configuration; applying it alone would still be classical-only. `core/airdesk-ffi` is AirDesk's separate UniFFI core library and does not configure Iroh.
- Iroh 1.4.1's underlying `noq` handshake metadata can expose the negotiated `NamedGroup` to Rust consumers, but only with matching `noq`/rustls versions and a connection handshake-data downcast. The pinned foreign-language wrapper does not expose equivalent data.
- AWS-LC is a new native cross-compilation dependency for the Apple slices and Android ABIs. The existing release artifacts, build scripts, and platform interop must all be rebuilt and qualified together. No transport feature is enabled in this change because doing it only on the Rust helper would leave the shipped app peers classical and unobservable.

## Implementation sequence

1. **SEC-03 grant boundary (started):** host-side `MacTerminalGrantIssuer` creates the existing Ed25519 `COSE_Sign1` format from the paired Mac device identity. `MacPairingModel` permits issuing only for an authenticated endpoint mapped to a trusted, currently connected paired device. The Rust verifier accepts the signed grant, and the `airdeskd` executable requires an issuer public key rather than silently using the legacy lease-only path. The coordinator now fails closed for `.airdeskd` instead of minting a local lease. Private key material is not sent to the daemon.
2. **Complete SEC-03 before production:** add the authenticated dedicated fabric request/response channel, bind every grant request to the transport endpoint-to-device mapping, replace the static CLI issuer and peer maps with pairing-registry updates/revocations, connect `SessionCoordinator` to host-issued grants, and package the separate helpers with per-user `SMAppService` LaunchAgents. Add end-to-end denial-before-PTY tests and exercise the Mac host path. The current local work is not yet a production issuer flow.
3. **PQ transport build:** rebuild every AirDesk-owned Iroh endpoint (including the Swift/Kotlin FFI artifacts and any self-hosted relay) with the same supported hybrid KEX provider. Keep classical negotiation during migration, but expose the negotiated group and make downgrade policy explicit for sensitive sessions. Verify actual group selection in integration tests on each platform.
4. **App-layer offline key wrapping:** only if AirDesk must deliver encrypted data to an offline peer independently of the transport, add a versioned hybrid KEM wrap for the workspace key. Keep the AES-GCM envelope and version the recipient/key-wrap metadata. Do not rely on WebCrypto PQ until browser support is interoperable or ship an audited, maintained WASM implementation.
5. **PQ authentication:** define versioned dual-signature device and grant formats after independent interop review. During a hybrid period require both classical and PQ signatures; never accept either one as sufficient. Bind both algorithm identifiers and signatures to the same canonical signed bytes. Update QR/offer size limits and revocation/rotation handling before rollout.

## Evidence and sources

- NIST FIPS 203, Module-Lattice-Based Key-Encapsulation Mechanism Standard: https://csrc.nist.gov/pubs/fips/203/final
- NIST SP 800-227, Recommendations for Key-Encapsulation Mechanisms (including hybrid PQ/traditional key establishment): https://csrc.nist.gov/pubs/sp/800/227/final
- RFC 10024, PQ/T Hybrid Key Agreement Mechanisms for TLS 1.3: https://datatracker.ietf.org/doc/rfc10024/
- NIST FIPS 204, Module-Lattice-Based Digital Signature Standard: https://csrc.nist.gov/pubs/fips/204/final
- Apple, Prepare your network for quantum-secure encryption in TLS: https://support.apple.com/en-us/122756
- Apple CryptoKit ML-KEM API availability: https://developer.apple.com/documentation/cryptokit/mlkem768
- Android, Cryptography: https://developer.android.com/privacy-and-security/cryptography
- Google Conscrypt releases: https://github.com/google/conscrypt/releases
- WICG, Modern Algorithms in the Web Cryptography API (community draft, not a W3C Standard): https://wicg.github.io/webcrypto-modern-algos/
- Iroh, Post-quantum key exchange: https://www.iroh.computer/blog/iroh-post-quantum-handshakes
- Iroh 1.4.1 Cargo features: https://raw.githubusercontent.com/n0-computer/iroh/v1.4.1/iroh/Cargo.toml
- Iroh 1.4.1 PQ-preferred example: https://raw.githubusercontent.com/n0-computer/iroh/v1.4.1/iroh/examples/prefer-pq-key-exchange.rs
- Rustls 0.23.46 feature definitions: https://raw.githubusercontent.com/rustls/rustls/v/0.23.46/rustls/Cargo.toml
- Iroh FFI 1.2.0 dependency manifest: https://raw.githubusercontent.com/n0-computer/iroh-ffi/v1.2.0/Cargo.toml
- Iroh FFI 1.2.0 endpoint API: https://raw.githubusercontent.com/n0-computer/iroh-ffi/v1.2.0/src/endpoint.rs

This is an implementation-oriented platform survey, not a cryptographic audit or a claim that each vendor feature was exercised on physical devices. Confirm actual negotiated groups against the exact shipped artifacts before claiming PQ protection.
