# Architecture remediation handover

Updated: 2026-12-10

## Current status

- Repository: `amharik/AirDesk`, branch `dev`, remote `origin`.
- Commits `9978a94` (Rust grant verification), `88e56e0` (Mac grant signer), and `6d64303` (Wanix terminal-stream prototype) were pushed to `origin/dev` with owner authorization. Later SEC-03 implementation, workflow fixes, and handover notes are local and have not been pushed.
- The latest reported CI status for `6d64303` was 8 failures and 2 passes: `rust` and `bindings` passed; daemon formatting, script execute permissions, and a missing optional Rolldown native binding failed. These results do not cover current local changes.
- SEC-03 remains partial and unverified. A dedicated grant message exchange, Mac-side request validation/signing path, separate terminal transport setup, and grant-refresh hooks are present locally. The production route provider is unset, the daemon registry/issuer configuration remains static, sandbox/backend qualification is open, and end-to-end builds/tests have not run.
- Do not claim AirDesk has post-quantum transport or authentication. Research recommends a staged hybrid X25519 + ML-KEM-768 transport target and preserving AES-256-GCM; the shipped Rust, native-app and browser peers do not have a proven common negotiated PQ implementation.

## Approved decisions

- Provider-issued signed terminal grants over a dedicated authenticated fabric channel. Authenticated endpoint IDs map to paired device IDs; terminal-frame `client_id` is never caller identity. Retain the journal. Retain and report native codec fallback. Use “control token” vocabulary while preserving existing wire names.
- The owner retained Mac App Store distribution with a sandboxed app and sandboxed helpers, and selected investigation of a different sandbox-compatible terminal backend before packaging. Earlier helper packaging and per-user `SMAppService` LaunchAgents remain an intended direction only if the backend and sandbox lifecycle are qualified. This does not authorize a Developer ID distribution target.
- For this SEC-03 version, keep Ed25519 COSE grants and sign in the Mac app process using the existing device identity. Send signatures, never private-key bytes, to the daemon. The existing CryptoKit key is a Keychain generic-password item loaded into the signer process; it is not a Secure Enclave non-exportable key.

## Mac App Store terminal-backend gate

Apple documents bundled `SMAppService` LaunchAgents and sandboxed command-line helpers, but the App Sandbox entitlement set has no documented PTY/device-node access grant. The documentation reviewed does not establish whether `posix_openpt`/`forkpty` works in a sandboxed helper, so do not assume the current `airdeskd` shell PTY can run in a Mac App Store build. Running an arbitrary shell also needs App Review policy review. The app-to-agent socket location and required App Group entitlement are not implemented. The owner chose to keep the Mac App Store target and first investigate an alternative sandbox-compatible terminal backend; do not package the current PTY daemon or switch distribution targets based on assumption.

Read-only backend findings:

- Wanix 0.4.0-rc2 is already bundled and runs in `AirDeskMac/MacWanixRuntime.swift` inside WKWebView. It provides a virtual WASM-hosted `rc` shell and terminal stream, not a POSIX PTY. Its `#task/<id>/term/data` stream is an in-memory full-duplex pipe with one consumer, with no tee/replay. Remote multi-client attachment would need AirDesk-side fan-out/replay; resize semantics and shell/process survival after WebView reload are not provided and must not be claimed.
- `just-bash` 3.6.0 is used only for offline/local preview. Its `Bash.exec()` is batch-oriented, returns output after the script completes, accepts stdin up front, resets shell state per call, and provides neither an interactive persistent session nor a PTY. It is not a terminal-backend candidate without substantial new semantics.
- A Wanix terminal-stream prototype was committed in `6d64303` and pushed to `origin/dev`; no build or test result is available yet. On the Mac only, the desktop forces the existing WTerm frontend to remain the single reader of Wanix's in-memory pipe, copies its raw output to `MacWanixRuntime`, and routes native input through the same WTerm writer. `MacWanixTerminalStream` adds bounded in-process fan-out/replay with an explicit replay-gap event. This is not a network transport and only works while the desktop Terminal app is mounted; its teardown/WebView-restart behavior does not preserve the shell. The added macOS tests cover replay/fan-out and a WKWebView command round trip. The GitHub status query after the push reported no checks yet. Sandbox execution, remote-load behavior, true resize semantics, process survival and production multi-client attachment remain unqualified.

The selected network topology remains: `airdeskd-fabric` is the network-facing terminal endpoint; the Mac app sends the authenticated endpoint ID/ticket to iOS, which establishes a separate terminal connection. PQ key establishment is separate from grant authentication. Any later PQ signature migration must be versioned and require both classical and PQ signatures during a hybrid transition, never “either”.

## Implemented but not CI-verified

Previously committed in `9978a94`:

- `core/airdeskd/src/grant.rs`: bounded Ed25519 COSE_Sign1 verification, claim/scope validation, `cose1.` token references, grant-ID collision checks and Rust unit tests.
- `core/airdeskd/src/session.rs`: verifier-based Attach/Write/Resize/Detach authorization before session/PTY access; legacy lease behavior remains available when a library caller does not configure a verifier.
- `core/airdeskd/src/main.rs`: `--grant-issuer DEVICE_ID=ED25519_PUBLIC_KEY_HEX` configuration.
- `core/airdeskd/src/lib.rs`, `core/airdeskd/tests/daemon.rs`, and prior handover/tracker notes: grant exports, denial coverage, and progress recording.

Changes in the Mac grant follow-up commit:

- `AirDeskMac/MacTerminalGrantIssuer.swift`, `AirDeskMac/MacPairingModel.swift`, and `AirDeskMacTests/MacTerminalGrantIssuerTests.swift`: Mac app-side grant creation, allowed only for a trusted registry peer connected on the authenticated Mac pairing endpoint, with signature/claim tests.
- `AirDesk/Remote/CapabilityScopedTerminal.swift`, `AirDesk/Session/SessionCoordinator.swift`, `AirDesk/Features/Settings/RemoteTerminalSettingsView.swift`, and `AirDeskTests/SessionCoordinatorLeaseTests.swift`: paired-host authorization now fails closed with a typed error instead of minting a local lease, with user-visible explanation and a regression test.
- `core/airdeskd/src/main.rs` and `core/airdeskd/tests/daemon.rs`: require an issuer key at executable startup and test malformed/unauthenticated requests are denied before PTY access.
- `docs/ADR.md`, `docs/architecture/security-model.md`, `docs/research/post-quantum-device-transport-and-grants.md`, `docs/planning/architecture-remediation.md`, and `milestones.md`: accurately record the signer caveat, PQ recommendation, current implementation and remaining gates.

Committed Mac App Store backend prototype (not qualified):

- `AirDeskMac/MacWanixTerminalStream.swift` provides bounded replay, fan-out to up to eight in-process subscribers, and an explicit replay-gap event when requested output has expired or a subscriber falls behind.
- `AirDeskMac/MacWanixRuntime.swift` accepts bounded Base64 output messages from the WebKit bridge and writes bounded input to the mounted WTerm bridge. The Mac-injected flag selects WTerm; the shared `apps.js` change is mirrored in the Android asset copy and is inert unless the Mac-only flag is set.
- `AirDeskMacTests/MacWanixTerminalStreamTests.swift` adds stream unit tests and a real bundled-WKWebView command round-trip test. These tests have not been executed. The prototype does not implement `airdeskd-fabric` routing, authenticated device grants, terminal resize, headless operation, or survival after the Terminal app/WebView exits.

## SEC-03 blockers and next work

1. The selected topology is partially scaffolded: grant requests travel over the authenticated pairing endpoint, and `IrohTerminalFabricTransport` can connect over `airdesk/terminal-fabric/0` using a route descriptor. The production Mac app does not provide the daemon endpoint ID/ticket, however, and no component starts or packages `airdeskd-fabric`. Keep the endpoint-to-device pairing mapping authoritative across the grant and terminal paths; do not claim a working end-to-end route while the route provider is unset.
2. The grant exchange and iOS grant-refresh hooks are present locally, but are unbuilt and untested. Add coverage for peer mismatch, refusal, expiry/refresh, replay, revocation, and denial before terminal start; verify the host-signed grant and route against the actual daemon endpoint.
3. Replace the static `--grant-issuer` key and `airdeskd-fabric` CLI peer maps with safe, dynamic pairing-registry issuer/mapping updates and immediate trust-revocation enforcement.
4. Verify and assess the committed Wanix stream prototype before treating Wanix as a backend candidate: run the macOS integration test, qualify shell bytes through WTerm, measure native bridge/backpressure behavior, and determine how resizing, terminal lifetime independent of the visible app, reconnect, and multiple remote clients should work. Its in-memory stream still does not survive terminal-app/WebView termination. Keep the current PTY daemon unshipped in the Mac App Store target unless its sandbox behavior is directly qualified. Design helper packaging/signing, per-user `SMAppService` lifecycle, App Group IPC and restart behavior only after a backend meets accepted terminal semantics.
5. Run Rust format/clippy/tests and Mac/iOS tests, then qualify the Mac host flow. The latest workflows fix previous direct-script permission errors, but have not been rerun. The DesktopShell check also needs its missing optional Rolldown binding issue resolved. Do not push further SEC-03 changes without fresh explicit authorization.

Useful checks when a permitted CI run is available:

- `cargo fmt --manifest-path core/airdeskd/Cargo.toml --all -- --check`
- `cargo clippy --manifest-path core/airdeskd/Cargo.toml --all-targets --locked -- -D warnings`
- `cargo test --manifest-path core/airdeskd/Cargo.toml --locked`

## Post-quantum research

The report is `docs/research/post-quantum-device-transport-and-grants.md`. Recommendation: target standardized hybrid X25519 + ML-KEM-768 (`X25519MLKEM768`) for key establishment when all shipped AirDesk-owned peers can interoperate and expose the negotiated group; retain AES-256-GCM. Do not enable PQ only in the Rust endpoint and imply universal protection. Pairing, Ed25519/P-256 identity signatures and grant authentication remain classical. Validate vendor/platform feature claims and actual negotiation against the exact shipped artifacts before making a product claim.