# Architecture remediation handover

Updated: 2026-12-08

## Instruction for the next instance

The owner approved SEC-01 through SEC-04 for implementation and directed work to proceed. D1–D4 are also approved. Continue implementation, but do not mark SEC-02 or SEC-04 complete until the verification and acceptance gates pass. Commit each M-R item separately as requested. Do not push or open a PR unless explicitly asked.

## Repository snapshot

- Branch: `dev`, tracking `origin/dev`; the current remediation commits are not pushed.
- New commits:
  - `a4b5cd6` — `docs: approve security remediation implementation`
  - `8b90974` — `SEC-02: reject malformed lease records`
  - `2e1d09f` — `SEC-04: bind fabric peers to paired device IDs`
- Earlier commits: `52c053a` — `docs: add architecture remediation plan`; `6d5adcb` — `SEC: harden input logging and daemon leases`.
- No tests or CI checks have been run for the SEC-02/SEC-04 implementation commits. These commits record implementation in progress, not accepted or production-ready behavior. No push or PR was made.

## Owner decisions — resolved

D1–D4 were approved on 2026-12-07. The security recommendations SEC-01 through SEC-04 are approved for implementation; approval does not mean acceptance criteria have passed.

- D1: the host daemon issues signed `COSE_Sign1` terminal grants; the coordinator requests grants instead of minting them. The grant exchange uses a dedicated fabric channel and authenticated peer identity.
- D2: retain the hand-rolled journal; repair its commit point and add compaction. Do not adopt SQLite WAL in this tranche.
- D3: retain the native codec fallback during rollout, reporting it through a typed `binding-unavailable` event and counter.
- D4: rename input “leases” to “control tokens” in code; preserve wire names until a protocol-version bump.

SEC-02 must fail closed when authenticated transport identity is missing. Never use terminal-frame `client_id` as caller identity. SEC-04 maps each allowlisted Iroh endpoint ID to its paired device ID; these are distinct identities, and lease authorization compares the mapped device ID with the lease requester. The iOS fabric admits an untrusted peer only for pairing-channel traffic during an explicit, time-limited invitation; it closes admission on expiry, cancellation, failure or non-pairing traffic. General connection callbacks occur only after registry trust is recorded.

## Current M-R status

Tracker: `milestones.md`, section `M-R — Architecture remediation`. Scope and acceptance criteria: `docs/planning/architecture-remediation.md`.

- Done: SEC-01, HYG-03.
- In progress, committed but unverified: SEC-02 (strict lease-record parser hardening) and SEC-04 (transport identity binding, Unix socket hardening and iOS pairing admission).
- Blocked: SEC-03, until SEC-02/SEC-04 are verified. The Mac host integration decisions are resolved and recorded below; implementation of those choices remains.
- Pending: DUR-01–DUR-06, STR-01–STR-07, HYG-01, HYG-02 and HYG-04.

## Implementation recorded in the new commits

- SEC-02: `LeaseRegistry::from_records` rejects duplicate/unknown fields, malformed `revoked` values and duplicate lease IDs; daemon tests cover those cases and zero expiry.
- SEC-04 Rust: `airdeskd-fabric` requires an explicit trusted endpoint allowlist and one endpoint-to-device mapping per peer. The bridge rejects unknown peers before opening the daemon socket and passes both identities in a private `ADPEER01` preamble. The daemon checks Unix peer UID, uses a mode-0600 socket, refuses to replace non-socket paths, and supplies only the mapped device ID to authorization; absent preambles remain unauthenticated.
- SEC-04 iOS: `IrohFabricPeer` gates untrusted incoming/outgoing peers and allows one pairing-only connection while admission is active. Non-pairing traffic is blocked, admission expires or is ended on failure/cancellation, and trust promotion emits the connected callback only after registry trust. `AppEnvironment` supplies the trust predicate; `PairingLiveSession` enforces invitation expiry on both sides.
- Tests added/updated: Rust CLI/parser, daemon, fabric bridge; Swift fabric peer, live pairing and workspace sync.
- Error handling: an untrusted outgoing connection without an active invitation reports `An explicit pairing invitation is required for an untrusted peer.`; expired verification reports that the invitation expired and a new session must be started.
- Planning/ADR docs record the SEC approvals, D1–D4, and the implementation blockers. The code changes are committed but remain unverified.

## Exact remaining blockers

1. Verification: CI was triggered by the authorized push of `a8fa939`; GitHub reported 13 checks queued at the last status query. No results have been seen yet. Keep SEC-02/SEC-04 in progress until daemon format/clippy/tests and relevant iOS fabric/pairing/workspace-sync checks pass and failures are fixed. Do not repeatedly poll while checks are running.
2. Service deployment decision is resolved: install/manage `airdeskd` and `airdeskd-fabric` as separate per-user macOS services. Their install, startup/restart lifecycle and socket configuration remain unimplemented; there is no production `--lease-file` provisioning path.
3. Registry decision is resolved: mappings must be loaded dynamically from the Mac pairing registry. The current bridge only supports static CLI mappings; live provisioning and immediate revoke/removal updates remain unimplemented.
4. Signing-key decision is resolved: use the Mac device identity Ed25519 key through a Keychain-backed signer interface; raw private-key bytes must not leave Keychain. The signer interface/service remains unimplemented.
5. Same-UID processes are trusted for daemon IPC, as approved by the owner. Physical iOS↔Mac terminal flow and host deployment remain unqualified. SEC-03 must not be described as production-ready until grant issuance, verification, host wiring and denial-before-PTY tests pass.

## Verification to do

Run the daemon checks used by CI:

- `cargo fmt --manifest-path core/airdeskd/Cargo.toml --all -- --check`
- `cargo clippy --manifest-path core/airdeskd/Cargo.toml --all-targets --locked -- -D warnings`
- `cargo test --manifest-path core/airdeskd/Cargo.toml --locked`

Run relevant iOS tests/CI for fabric, pairing and workspace sync. Then review the results and re-evaluate SEC-02/SEC-04 acceptance before proceeding to SEC-03. After SEC-03, continue the remaining M-R items in `docs/planning/architecture-remediation.md` and `milestones.md`.

## Important product limitation

The current work does not make the terminal fabric path production-ready. The Mac host daemon/bridge, lease-file provisioning, registry-driven peer mapping, grant-key provisioning and physical-device qualification remain open. Do not push these commits without explicit user authorization.
