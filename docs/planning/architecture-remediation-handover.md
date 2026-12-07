# Architecture remediation handover

Updated: 2026-12-08

## Current status

- Repository: `amharik/AirDesk`, branch `dev`, remote `origin`.
- Existing local commit `9978a94` (`SEC-03: add terminal grant verification`) and this local SEC-03 follow-up commit are ahead of `origin/dev`; neither has been pushed. The owner authorized local commits, but not pushing these changes.
- SEC-02 and SEC-04 are owner-approved under the assumed-green-CI instruction. The last recorded GitHub status query had no checks reported; do not describe CI as observed green.
- SEC-03 is partially implemented, not resolved. The coordinator fails closed for paired-host authorization rather than minting a local lease, but the host grant exchange is not implemented. The local follow-up commit has not been built, formatted, linted or tested.
- Do not claim AirDesk has post-quantum transport or authentication. Research recommends a staged hybrid X25519 + ML-KEM-768 transport target and preserving AES-256-GCM; the shipped Rust, native-app and browser peers do not have a proven common negotiated PQ implementation.

## Approved decisions

- Provider-issued signed terminal grants over a dedicated authenticated fabric channel. Authenticated endpoint IDs map to paired device IDs; terminal-frame `client_id` is never caller identity. Retain the journal. Retain and report native codec fallback. Use “control token” vocabulary while preserving existing wire names.
- Install `airdeskd` and `airdeskd-fabric` as separate embedded per-user helpers, managed as per-user LaunchAgents through Apple `SMAppService`.
- For this SEC-03 version, keep Ed25519 COSE grants and sign in the Mac app process using the existing device identity. Send signatures, never private-key bytes, to the daemon. The existing CryptoKit key is a Keychain generic-password item loaded into the signer process; it is not a Secure Enclave non-exportable key.
- PQ key establishment is separate from grant authentication. Any later PQ signature migration must be versioned and require both classical and PQ signatures during a hybrid transition, never “either”.

## Implemented locally

Previously committed in `9978a94`:

- `core/airdeskd/src/grant.rs`: bounded Ed25519 COSE_Sign1 verification, claim/scope validation, `cose1.` token references, grant-ID collision checks and Rust unit tests.
- `core/airdeskd/src/session.rs`: verifier-based Attach/Write/Resize/Detach authorization before session/PTY access; legacy lease behavior remains available when a library caller does not configure a verifier.
- `core/airdeskd/src/main.rs`: `--grant-issuer DEVICE_ID=ED25519_PUBLIC_KEY_HEX` configuration.
- `core/airdeskd/src/lib.rs`, `core/airdeskd/tests/daemon.rs`, and prior handover/tracker notes: grant exports, denial coverage, and progress recording.

Changes included in this local follow-up commit:

- `AirDeskMac/MacTerminalGrantIssuer.swift`, `AirDeskMac/MacPairingModel.swift`, and `AirDeskMacTests/MacTerminalGrantIssuerTests.swift`: Mac app-side grant creation, allowed only for a trusted registry peer connected on the authenticated Mac pairing endpoint, with signature/claim tests.
- `AirDesk/Remote/CapabilityScopedTerminal.swift`, `AirDesk/Session/SessionCoordinator.swift`, `AirDesk/Features/Settings/RemoteTerminalSettingsView.swift`, and `AirDeskTests/SessionCoordinatorLeaseTests.swift`: paired-host authorization now fails closed with a typed error instead of minting a local lease, with user-visible explanation and a regression test.
- `core/airdeskd/src/main.rs` and `core/airdeskd/tests/daemon.rs`: require an issuer key at executable startup and test malformed/unauthenticated requests are denied before PTY access.
- `docs/ADR.md`, `docs/architecture/security-model.md`, `docs/research/post-quantum-device-transport-and-grants.md`, `docs/planning/architecture-remediation.md`, and `milestones.md`: accurately record the signer caveat, PQ recommendation, current implementation and remaining gates.

## SEC-03 blockers and next work

1. Add a dedicated authenticated fabric grant request/response channel, bind each request to the transport endpoint-to-device mapping, and deliver the Mac-signed grant to the terminal client.
2. Implement the asynchronous authenticated host grant request in `AirDesk/Session/SessionCoordinator.swift`; it currently fails closed for `.airdeskd` and retains local authorization only for SSH. Carry the signed grant in `FabricTerminalDriver` and handle its expiry/reconnect lifecycle.
3. Replace the static `--grant-issuer` key and `airdeskd-fabric` CLI peer maps with safe, dynamic pairing-registry issuer/mapping updates and immediate trust-revocation enforcement.
4. Package and sign both helper binaries, register/manage their per-user LaunchAgents through `SMAppService`, and wire secure socket paths and lifecycle/restart behavior.
5. Run Rust format/clippy/tests and Mac/iOS tests, add end-to-end tests for peer matching, refusal, expiry/replay, revocation and denial-before-PTY, and qualify the Mac host flow. Do not push without fresh explicit authorization for these changes.

Useful checks when a permitted CI run is available:

- `cargo fmt --manifest-path core/airdeskd/Cargo.toml --all -- --check`
- `cargo clippy --manifest-path core/airdeskd/Cargo.toml --all-targets --locked -- -D warnings`
- `cargo test --manifest-path core/airdeskd/Cargo.toml --locked`

## Post-quantum research

The report is `docs/research/post-quantum-device-transport-and-grants.md`. Recommendation: target standardized hybrid X25519 + ML-KEM-768 (`X25519MLKEM768`) for key establishment when all shipped AirDesk-owned peers can interoperate and expose the negotiated group; retain AES-256-GCM. Do not enable PQ only in the Rust endpoint and imply universal protection. Pairing, Ed25519/P-256 identity signatures and grant authentication remain classical. Validate vendor/platform feature claims and actual negotiation against the exact shipped artifacts before making a product claim.