# Architecture remediation handover

Updated: 2026-12-08

## Instruction for the next instance

The owner has resumed work and approved the pending SEC-02/SEC-04 gates. Treat SEC-02 and SEC-04 as accepted under the owner's assumed-green-CI instruction, but do not claim that CI was observed green: the latest GitHub status query for `dev` at `9562d97` reported that no checks had reported. The owner selected embedded helper binaries and per-user LaunchAgents managed through Apple's `SMAppService`. Continue SEC-03; the remaining signer algorithm/key-storage conflict is documented below. Each completed M-R item is to be committed separately. Do not commit or push without explicit authorization for those specific changes; no pull request was requested.

## Repository snapshot

- Branch: `dev`, tracking `origin/dev`; the last status check reported it up to date with `origin/dev`.
- Pushed remediation commits include:
  - `a4b5cd6` — `docs: approve security remediation implementation`
  - `8b90974` — `SEC-02: reject malformed lease records`
  - `2e1d09f` — `SEC-04: bind fabric peers to paired device IDs`
  - `a8fa939` — `docs: update architecture remediation handover`
  - `9562d97` — `docs: record host grant integration choices`
- Earlier relevant commits: `6d5adcb` — `SEC: harden input logging and daemon leases`; `52c053a` — `docs: add architecture remediation plan`.
- Current uncommitted work, as of the last `git_status` and subsequent documentation edits:
  - Modified: `core/airdeskd/src/lib.rs`, `core/airdeskd/src/main.rs`, `core/airdeskd/src/session.rs`, `milestones.md`, `docs/planning/architecture-remediation-handover.md`.
  - Untracked: `core/airdeskd/src/grant.rs`.
- No build, formatting, lint, Rust tests or post-edit review has been performed on the uncommitted Rust changes. Do not describe them as compiling or verified.

## Owner decisions

D1–D4 are approved:

- D1: the host daemon issues signed `COSE_Sign1` terminal grants; the coordinator requests grants rather than minting them. Grant exchange is to use a dedicated fabric channel and authenticated peer identity.
- D2: retain and repair the hand-rolled journal; do not adopt SQLite WAL in this tranche.
- D3: retain the native codec fallback during rollout and report it through a typed `binding-unavailable` event and counter.
- D4: use “control token” vocabulary for input arbitration; preserve wire names until a protocol-version bump.

SEC-02 must fail closed without authenticated transport identity. Never treat terminal-frame `client_id` as caller identity. SEC-04 maps authenticated Iroh endpoint IDs to paired device IDs; these identities are distinct.

SEC-03 host decisions: install/manage `airdeskd` and `airdeskd-fabric` as separate per-user macOS services; embed the helpers and register them as per-user LaunchAgents through Apple's `SMAppService`; dynamically load endpoint/device mappings from the Mac pairing registry; use a Keychain-backed signer without exporting raw private-key material; same-UID processes are trusted for local daemon IPC. The signing algorithm remains subject to the blocker below.

## Current M-R status

Tracker: `milestones.md`, section `M-R — Architecture remediation`. Scope and acceptance criteria: `docs/planning/architecture-remediation.md`.

- SEC-01 and HYG-03 were previously recorded as done.
- SEC-02 and SEC-04 implementation commits are pushed and owner-approved as complete under the assumed-green-CI instruction. GitHub status for `dev` at `9562d97` returned “none have reported”; this is not an observed green result. Preserve that distinction.
- SEC-03 is in progress locally and incomplete. The Rust verifier work described below is uncommitted and unverified; Mac signing, grant exchange and host integration remain absent. Embedded LaunchAgent packaging is owner-approved; signing algorithm/key custody needs owner clarification before implementing the issuer.
- DUR-01–DUR-06, STR-01–STR-07, HYG-01, HYG-02 and HYG-04 remain pending unless the tracker has since changed.

## SEC-02/SEC-04 implementation recorded in pushed commits

- SEC-02: `LeaseRegistry::from_records` rejects duplicate/unknown fields, malformed `revoked` values and duplicate lease IDs; daemon tests cover those cases and zero expiry.
- SEC-04 Rust: `airdeskd-fabric` requires an explicit trusted endpoint allowlist and one endpoint-to-device mapping per peer. The bridge rejects unknown peers before opening the daemon socket and passes both identities in a private `ADPEER01` preamble. The daemon checks Unix peer UID, uses a mode-0600 socket, refuses to replace non-socket paths, and supplies only the mapped device ID to authorization; absent preambles remain unauthenticated.
- SEC-04 iOS: `IrohFabricPeer` gates untrusted incoming/outgoing peers and allows one pairing-only connection while admission is active. Non-pairing traffic is blocked, admission expires or ends on failure/cancellation, and trust promotion emits the connected callback only after registry trust. `AppEnvironment` supplies the trust predicate; `PairingLiveSession` enforces invitation expiry on both sides.
- Tests were added/updated for Rust parsing, daemon and bridge behavior, and Swift fabric peer, live pairing and workspace sync. Their CI/test status is not verified here.

## SEC-03 local work and exact remaining work

Uncommitted Rust work currently:

- `core/airdeskd/src/grant.rs`: a strict v1 Ed25519 `COSE_Sign1` terminal-grant verifier, bounded custom CBOR parser, `cose1.` base64url references in the existing lease-ID field, terminal scope checks, grant-ID collision detection and unit tests.
- `core/airdeskd/src/lib.rs`: exports the grant module and public grant types/helpers.
- `core/airdeskd/src/session.rs`: optional signed-grant verification in `Daemon`; when configured, attach/write/resize/detach require a signed token and authenticated caller before session/PTY access. Legacy lease-registry behavior remains when no grant verifier is configured.
- `core/airdeskd/src/main.rs`: optional `--grant-issuer DEVICE_ID=ED25519_PUBLIC_KEY_HEX` configuration that installs the verifier.

These changes have not been reviewed after editing, compiled, formatted, linted or tested. The verifier is not wired to a Mac signing/request flow. The CLI issuer key is static, not loaded from the pairing registry. No commit was made for this work.

Still required for end-to-end SEC-03:

1. Review the current diff and run the Rust checks below; fix any failures before extending the change.
2. Add daemon-level tests proving invalid or unauthenticated signed-grant Attach/Resize/Write requests are denied before PTY spawn/write.
3. Implement authenticated dedicated fabric grant request/response channel.
4. Implement Mac Keychain-backed signing interface using the device identity key, without exporting raw private-key material.
5. Load endpoint/device mappings and revocations dynamically from the Mac pairing registry.
6. Implement separate per-user service lifecycle and grant/lease provisioning.
7. Migrate `SessionCoordinator` to asynchronously request grants for remote providers while retaining an explicitly named local SSH authorization path; carry the issued signed grant through `FabricTerminalDriver`.
8. Add Rust, Swift and macOS tests for signature, expiry, replay, scope, issuer trust, refusal, peer matching and denial before PTY bytes.
9. Update `milestones.md` and this handover to distinguish owner approval/assumptions from observed verification. Commit SEC-03 as its own M-R item only when complete and accepted.

## Current blocker requiring owner clarification

The owner selected embedded helper binaries with per-user LaunchAgents registered through `SMAppService`; Apple documents LaunchAgent plists in `Contents/Library/LaunchAgents` and a bundle-relative `BundleProgram` for each helper. A separate incompatibility remains: ADR-031 specifies Ed25519 `COSE_Sign1` grants, but Apple's macOS 14 Security/CryptoKit APIs do not provide a non-exportable Ed25519 Keychain signing handle. CryptoKit Ed25519 keys are stored as generic-password bytes and must be loaded into process memory to sign; Apple's non-exportable Secure Enclave signing keys are P-256 only. The current Rust verifier accepts Ed25519 only.

Owner decision needed: either retain Ed25519 v1 and allow the private seed to be loaded transiently into an in-process Keychain signer (never passed to the daemon or written outside Keychain), or amend the grant format to ES256/P-256 and use a non-exportable Secure Enclave issuer key associated with the paired Mac device ID. The second route changes ADR-031 and requires Rust verifier/protocol changes; the first relaxes the strict “raw private-key bytes never leave Keychain” requirement.

## Verification commands

Run from the project root when work resumes:

- `cargo fmt --manifest-path core/airdeskd/Cargo.toml --all -- --check`
- `cargo clippy --manifest-path core/airdeskd/Cargo.toml --all-targets --locked -- -D warnings`
- `cargo test --manifest-path core/airdeskd/Cargo.toml --locked`

Also run relevant iOS fabric, pairing and workspace-sync checks. Latest GitHub status query for `dev` at `9562d97` returned no reported checks. The owner's instruction to assume CI green is an acceptance assumption, not an observed run or result.

## Product limitation

The current terminal fabric path is not qualified as production-ready. Signed-grant issuance and verification are not yet integrated end to end; Mac host deployment, pairing-registry-driven peer mappings, key provisioning and physical-device qualification remain open. Same-UID processes are trusted for daemon IPC by owner decision.
