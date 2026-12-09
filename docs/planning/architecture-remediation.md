# Architecture remediation plan

Status: in progress — SEC-01 and HYG-03 implemented; SEC-02 strict lease checks are in place, and SEC-04 transport binding is being implemented. D1–D4 were approved by the owner on 2026-12-07.
Source review: `/scratchpad/airdesk-architecture-review.md` (snapshot read on this branch)
Tracker: this plan adds the `M-R` section to `milestones.md`. Decisions go to `docs/ADR.md`.

This plan turns the review findings into ordered, testable work. It follows the repository conventions: `milestones.md` is the execution tracker, `docs/ADR.md` is the decision index, and every item lands with a test that can run in CI.

Scope note: the review covered the iOS app, `core/airdeskd` and the CI workflows. The web shell, Android, Cast, the display pipeline, the pairing state machines and the browser endpoint host were not reviewed. Their remediation is out of scope here.

## Security recommendation authorization

The owner has approved SEC-01 through SEC-04 for implementation and directs work to proceed. This approves the recommendations and implementation direction, not completion: M-R status remains acceptance-driven. SEC-02 and SEC-04 are in progress pending verification; SEC-03 remains blocked on those gates and the host integration choices listed below.

## Approved decisions

Owner-approved 2026-12-07. Implementation and verification remain tracked separately below.

| # | Decision | Approved choice | Follow-up |
| --- | --- | --- | --- |
| D1 | Who issues the terminal capability lease when the provider is a host daemon? | The host daemon issues signed `COSE_Sign1` grants over a dedicated fabric channel, verified with the existing `CapabilityAuthorizer` rules. `SessionCoordinator` requests grants instead of minting them. | SEC-03 |
| D2 | Replace the hand-rolled journal with an embedded store (SQLite WAL)? | No. Keep the journal; fix its commit point and add compaction (DUR-01, DUR-02). Revisit SQLite only if DUR-02 cannot keep commit cost flat; a new dependency still requires ADR-003 approval. | DUR-01, DUR-02 |
| D3 | Keep or remove the native codec fallback for the ADFP envelope? | Keep it during rollout, but report fallback through a typed event and counter. Remove it only after the shared core is proven on all call sites (ADR-024 gate). | STR-05 |
| D4 | Rename input "leases" to "control tokens"? | Yes. Reserve grant/lease vocabulary for authorization. Rename `InputLeaseManager` to `InputControlArbiter`; keep `leaseEpoch` wire fields until the next major protocol version, then rename to `controlEpoch`. | STR-04 |

## Phase 0 — Quick wins (small, low risk, unblocks the rest)

### SEC-01: Remove plaintext input logging

| Field | Value |
| --- | --- |
| Size | S (0.5 day) |
| Depends | — |
| Deps on it | nothing |

**Change**
- Remove debug `print()` calls from shipped `AirDesk/**` Swift sources rather than replacing payload traces with a new logging facade; preserve existing transport-failure callbacks and OSLog error reporting.
- Typed input is never logged at any level: `sendKey`, `sendText` and `KeyboardCapture` do not log payloads or counts.
- Keep the `-AirDeskUITestProbe` capture path in `handleBridgeMessage`, but gate it with `#if DEBUG`.

**Tests / checks**
- `scripts/check-logging.sh` fails on any `print(` in `AirDesk/**/*.swift`; the iOS workflow runs it for unit and UI-test jobs.
- Preserve the preview typing UI-test flow as the behavior regression check; the source gate prevents reintroducing device-log payloads.

**Acceptance**
- No `print()` calls remain in shipped `AirDesk/**/*.swift`; the grep gate runs in `ios.yml`.
- Typing into the preview keyboard produces no character in the device log.

**Risk:** low. The UI test probe path already keys off arguments; confirm `PreviewTypingTests` and `InputDiagnosticsTests` still pass.

### SEC-02: Fail-closed leases in `airdeskd`

| Field | Value |
| --- | --- |
| Size | S (1 day) |
| Depends | — |
| Deps on it | SEC-03 |

**Change** in `core/airdeskd/src/lease.rs` and `session.rs`:
- `TerminalLease::new` takes `expires_at_ms` and `session_id` as required inputs, not defaults.
- `authorize` rejects `expires_at_ms == 0` with `LeaseError::Invalid("expiry")`. There is no "never expires" sentinel.
- `session_id` must be non-empty. If wildcard scope is ever needed, add an explicit `SessionScope::Any` field instead of accepting an empty string.
- `authorize` takes the caller identity and compares it with `requester_device_id`, plus the existing session scope check. Missing/empty identity is denied.
- `LeaseRegistry::from_records` rejects `expires_at=0` and a missing `expires_at`; require a `lease-v2` header, reject duplicate/unknown fields, malformed revoke flags and duplicate lease ids, document it in `main.rs`, and keep a protocol fixture.
- `LeaseRegistry::revoke` validates the reason length before mutating `revoked`.
- `Daemon::handle` requires caller identity; until SEC-04 supplies the authenticated transport peer, Unix/stdio handling passes no identity and denies every operation (no use of the frame's untrusted `client_id`).

**Tests** in `core/airdeskd/tests/daemon.rs`:
- grant with `expires_at_ms = 0` fails;
- attach with an empty `session_id` fails;
- authorize with a different `requester_device_id` fails;
- revoke with a 300-byte reason returns an error and leaves the lease valid;
- `from_records` rejects a line without `expires_at`.

**Acceptance:** every new test passes; the existing 8 daemon tests still pass; a fixture under `protocol/fixtures/` records the strict lease file format.

**Compatibility:** this is a deliberate break for the lease file format. Version the format line in `from_records` (accept `lease-v2` lines, reject v1 lines with a typed error) so an old file fails loudly rather than being half-honoured.

### HYG-03: Daemon CI gates

| Field | Value |
| --- | --- |
| Size | XS (0.25 day) |
| Depends | — |

**Change:** extend the `daemon` job in `.github/workflows/core.yml` with `cargo fmt --manifest-path core/airdeskd/Cargo.toml --all -- --check` and `cargo clippy --manifest-path core/airdeskd/Cargo.toml --all-targets --locked -- -D warnings`. Add `cargo deny check licenses` or `cargo audit` for both Rust trees if the dependency-policy rules in ADR-003 allow it.

**Acceptance:** the workflow fails on an unformatted or warning-producing change in `core/airdeskd`.

### HYG-04: Documentation truth pass

| Field | Value |
| --- | --- |
| Size | XS (0.5 day) |
| Depends | — |

**Change**
- `docs/ADR.md:3` says it was consolidated from `docs/adr/` (31 files). The directory is absent from the tree, so the ~20 `docs/adr/*.md` links in `README.md` are broken. Either restore the directory or rewrite the README links to `docs/ADR.md` anchors.
- Reconcile test counts against one source: `README.md` says 585 iOS / 339 web / 174 Android; the same file's suite breakdown says 578 / 333 / 206; `docs/airdesk-product-architecture-review.md` says 323 web. Pick the latest CI run and state the date next to each number.
- Record in `capability-model.md` that the terminal lease is scoped to a session and provider, not an application instance, or fix the code to instance scope as part of SEC-03.

**Acceptance:** every internal documentation link resolves (add a link-check step); test counts match a dated CI run.

## Phase 1 — Security boundary for the terminal fabric

### SEC-03: Host-issued terminal grants (D1 approved; implementation pending)

| Field | Value |
| --- | --- |
| Size | L (4-6 days) |
| Depends | SEC-02, SEC-04 (peer identity available) |
| Deps on it | — |

**Context.** The Mac host does not yet run `airdeskd` (`AirDeskMac` has no daemon or bridge wiring), and nothing provisions a production grant issuer to the daemon. The fabric terminal path is therefore not production-ready. Do not present it as working until the end-to-end gates pass.

**Current gate.** SEC-02/SEC-04 are owner-approved under an assumed-green-CI instruction; no CI checks were reported for the latest pushed commit. The owner selected separate embedded `airdeskd` and `airdeskd-fabric` helpers, per-user `SMAppService` LaunchAgents, dynamic Mac pairing-registry mappings/revocations, an app-process Ed25519 signer, and same-UID trust at local daemon IPC. Local progress includes a Rust COSE verifier, Mac grant creation, and denial-before-PTY tests. The current binary requires a static `--grant-issuer` key, which is not yet production provisioning.

**Change**
- **ADR-031** records provider-issued Ed25519 COSE grants, scope `(workspace, session, requester, operations, expiry)`, the app-process signer boundary, and the separate PQ key-establishment decision.
- `core/airdeskd/src/grant.rs` verifies bounded COSE_Sign1 v1 grants, issuer, requester, audience, capability, session, operations, validity, and grant-id collisions. `core/airdeskd/src/session.rs` requires a valid grant before terminal operations whenever the verifier is configured. The executable requires `--grant-issuer`; legacy lease mode remains only in the library/tests.
- `AirDeskMac/MacTerminalGrantIssuer.swift` signs v1 Ed25519 grants using the Mac device identity; private-key bytes are not sent to the daemon. This key is loaded into the signer process and is not a Secure Enclave non-exportable key.
- A Mac-only Wanix terminal-stream prototype now copies bytes from the existing WTerm reader into a bounded native fan-out/replay stream and accepts input through the WTerm writer. The prototype forces WTerm on Mac and has an added WKWebView command round-trip test, but neither the build nor test has run. It is not wired to a remote Iroh terminal route, does not support a headless persistent session, and does not provide proven resize or process-survival semantics.
- Still required: dedicated authenticated grant request/response exchange, binding requests to the authenticated paired device, replacing static issuer/peer configuration with registry-fed updates and immediate revocation, and production signer/issuer provisioning. The owner retained a Mac App Store sandboxed app/helpers and chose to investigate an alternative backend; Apple documents no App Sandbox entitlement for PTY access. Qualify the Wanix prototype and sandbox behavior before packaging helpers or claiming remote terminal availability. The app-group IPC path and `SMAppService` lifecycle also remain unimplemented.
- `AirDesk/Session/SessionCoordinator.swift` now fails closed for `.airdeskd` authorization and terminal start until a signed host grant exchange exists; it does not mint or pass a local lease to a remote provider. Implement the asynchronous authenticated host-grant request and preserve local leases only for the SSH path.
- Carry and refresh the issued signed grant through `FabricTerminalDriver`, with its lifetime coordinated with reconnects and writes.

**Tests**
- Present locally: Rust grant-verifier tests, Mac grant-issuer signature/claim tests, and daemon tests that reject malformed or unauthenticated Attach/Write/Resize before PTY access.
- Still required: full Rust/Swift/macOS test runs; authenticated request/response and registry-revocation tests; SessionCoordinator refusal/no-fallback tests; deployed helper lifecycle and Mac host integration tests.

**Acceptance:** no code path mints a lease for a remote provider; authenticated host grants are issued and verified end to end; the daemon refuses unauthenticated or invalid-grant `Attach` before PTY spawn. SEC-03 remains in progress until the integration and qualification gates pass.

### SEC-04: Bind the fabric bridge to the authenticated peer

| Field | Value |
| --- | --- |
| Size | M (2 days) |
| Depends | SEC-02 |
| Deps on it | SEC-03 |

**Change**
- `core/airdeskd/src/fabric.rs`: read the authenticated `connection.remote_id()` in `FabricBridge::accept`, require membership in the explicit trusted-peer allowlist, resolve it to the paired device id, and hand both identities to the daemon using a private Unix-socket preamble (not a wire-format field). The device-id binding is required so SEC-02 compares the lease requester with the actual paired device principal, not an unrelated Iroh endpoint id.
- Add repeated `--trusted-peer <endpoint-id>` and `--peer-device <endpoint-id>=<device-id>` arguments to `airdeskd-fabric`; every trusted endpoint must have exactly one device mapping. An unknown or unmapped peer is closed before the daemon socket is opened.
- `core/airdeskd/src/server.rs`: authenticate Unix-socket peer credentials (`SO_PEERCRED` on Linux, `getpeereid` on macOS), require the daemon's effective UID, and create the socket with mode 0600. Decode the endpoint/device identity preamble only after checking socket credentials; requests without it remain identity-less and fail closed. Refuse to unlink an existing non-socket path.
- On iOS, reject untrusted incoming peers in `IrohFabricPeer.startAcceptLoop` before adoption. Allow only one pairing-only connection during a time-limited invitation, on both incoming and explicitly initiated outgoing pairing paths; restrict it to pairing-channel traffic and close it at expiry, cancellation, failure or any non-pairing message. Do not notify the app that a peer is connected until registry trust is recorded, then emit the normal connected callback.

**Tests**
- `core/airdeskd/tests/fabric_bridge.rs`: an untrusted endpoint is refused and the daemon sees zero frames.
- Swift: `IrohFabricPeerTests` — an incoming connection from an untrusted endpoint results in a close and no `onPeerConnected` callback.
- Socket credential test for the Unix path (skip on platforms without peer credentials).

**Acceptance:** a peer not in the trusted set cannot deliver a frame to the daemon; the check is at the transport, not the handler.

### DUR-01: Explicit journal commit point

| Field | Value |
| --- | --- |
| Size | M (2 days) |
| Depends | D2 |
| Deps on it | DUR-02 |

**Change** in `AirDesk/Workspace/WorkspaceStore.swift`:
- Make one write the commit point. Recommended: write the journal entry with its `journalSequence`, then the manifest carrying the same `journalSequence`; on load, read both and take the highest valid sequence. If the journal is ahead, promote that entry to the manifest (idempotently).
- Replace the current manifest-first `loadUnlocked` (`:104-136`) so it cannot return a stale valid manifest while a newer journal entry exists.
- Keep `unsupportedSchemaVersion` failing closed, as today.

**Tests** in `AirDeskTests/NativeWorkspaceStoreTests.swift`:
- a fake store that throws after the journal append and before the manifest replace must recover the journal entry on the next load;
- two commits never produce duplicate `revision` values in the journal;
- replay is idempotent (loading twice yields identical state);
- existing corruption/future-schema tests still pass.

**Acceptance:** a crash between the two writes loses no acknowledged commit, and the journal never contains two different entries for one revision.

### DUR-02: Journal compaction and O(1) append

| Field | Value |
| --- | --- |
| Size | M-L (3 days) |
| Depends | DUR-01 |
| Deps on it | nothing |

**Change**
- Keep `lastJournalSequence` in memory, initialized at open from the manifest, so `commitUnlocked` and `appendJournal` stop re-parsing the file (`:82`, `:163`, `:222-224`).
- Stop reading the whole journal in `repairJournalTailUnlocked` (`:249-277`); read only the tail bytes needed for the incomplete-line check.
- Add checkpointing: every N entries (configurable, default 256), write a snapshot file `workspace.snapshot.<seq>` and delete journal segments older than the snapshot. Read path: latest valid snapshot, then its segment.
- Bound the journal size and report the bound in diagnostics.

**Tests**
- a 1,000-commit test proves p50/p95 commit time does not grow with history (record a regression threshold in the test);
- a compaction test proves recovery after a crash during compaction (snapshot exists, old segment still valid);
- an interrupted-compaction test proves the loader falls back to the previous snapshot.

**Acceptance:** commit cost is flat in history length; journal size stays bounded.

### DUR-03: Host state without per-read disk I/O

| Field | Value |
| --- | --- |
| Size | S (1 day) |
| Depends | DUR-01 |
| Deps on it | nothing |

**Change**
- `WorkspaceHost.swift:57-68`: the `state` getter stops calling `store.load()`. Add one cached, lock-protected accessor with a documented freshness rule ("updated on commit and on reload/foreground"), and keep a separate `reload()` for explicit refresh.
- `AppEnvironment.workspaceHostState` (`:42`, `:577`) is assigned once today. Publish host state changes through an observer so handoff and degraded mode reach the UI.
- Add a main-thread-interactive test that asserts no disk read occurs during a state read.

**Acceptance:** reading `state` performs no filesystem or hash work; a handoff changes the published status without a relaunch.

### DUR-04: Atomic sync key record

| Field | Value |
| --- | --- |
| Size | M (2 days) |
| Depends | — |
| Deps on it | STR-02 (key manager extraction) |

**Change**
- `AirDesk/Sync/WorkspaceSyncKeyStore.swift`: add `SyncKeyRecord { version, key, generation, rotationIssuerDeviceId, pendingRotations }` stored as one versioned payload under a new account (`workspace-sync-record-<id>`).
- One-time migration: read the legacy key and state accounts, write the record, delete the legacy items, and keep the legacy reader for one release.
- `WorkspaceSyncKeyStoreState` stays the public shape; the store returns it from the record.
- `AppEnvironment.activateWorkspaceSync(key:)` (`:593-601`) and `(pairingKeys:)` (`:627-640`) must not lower the generation or overwrite a rotated key. Add a guard: if a stored record exists at generation G, a pairing bootstrap key may only be used when no record exists or the caller explicitly resets the workspace.

**Tests** in `AirDeskTests/WorkspaceSyncKeyRotationTests.swift`:
- re-pair a device holding a rotated key; sync decrypts without waiting for a host grant;
- a crash between record fields is impossible by construction (one write);
- legacy migration preserves generation and pending rotations.

**Acceptance:** no code path can desynchronise key material from its generation.

### DUR-05 / DUR-06: Small correctness fixes

| Field | Value |
| --- | --- |
| Size | XS (0.5 day) |
| Depends | — |

- **DUR-05:** `AppEnvironment.swift:377` — do not start the browser endpoint without a restored workspace. Remove the `"workspace.local"` fallback and surface `workspaceRestoreError` instead.
- **DUR-06:** `SessionCoordinator` must refuse to start a session without a restored workspace instead of keeping `Workspace.default` (`adoptBootWorkspace` is never called on restore failure).

**Acceptance tests:** a restore failure disables the browser endpoint and blocks session start with a typed, user-visible error.

## Phase 2 — Structure

Each item here is a refactor with no behaviour change. Land it behind the existing tests; the tests are the safety net, so migrate one concern at a time.

### STR-01: Session reducer and effect orchestrator

| Field | Value |
| --- | --- |
| Size | L (5-6 days) |
| Depends | Phase 0, Phase 1 |
| Deps on it | STR-03, HYG-01 |

**Change**, in this order, keeping `SessionCoordinator` as a facade so no view changes:
1. Extract `SessionStateMachine` (pure): `(state, event) -> (state, [effect])` for phase, stage, runtime state, recovery and fabric control. Add tests that reproduce the current transitions exactly.
2. Extract `InputRouteResolver` (pure): `(profile, fabric connected, settings) -> route`. Replaces the decisions in `applyFabricInputRoute`, `inputTransport.route` and `setMode`.
3. Extract `RemoteTerminalSession`: lease, reconnect policy with backoff, configuration push (`pushRemoteTerminalConfiguration`).
4. Extract `FabricControlArbiter`: `fabricControllerID`, lease epoch, grant/reclaim.
5. Turn the five `didSet` side effects into derived publishers. Move haptics and continuity out of `refreshContinuity` (`:427-460`) into the view layer.
6. Delete the old code paths after each step; do not leave both live.

**Tests**
- reducer transition table covering every current state change;
- route resolver truth table;
- existing `SessionCoordinator*Tests` pass unchanged (they are the regression net).

**Acceptance:** `SessionCoordinator` under ~500 lines; no `didSet` performs I/O or presentation; all current coordinator tests pass unmodified.

### STR-02: Composition root and fabric supervisor

| Field | Value |
| --- | --- |
| Size | M (3 days) |
| Depends | STR-01 (for the container to hold the new types) |
| Deps on it | — |

**Change**
- Add `AirDesk/App/AppContainer.swift`, built once in `AirDeskApp` and passed down (environment object or init). Constructor injection for settings, diagnostics, display, cast, entitlements, fabric, browser endpoint, workspace and sync.
- Collapse the three peer-connected handlers (`AppEnvironment.swift:208-214`, `:512-520`, `:281-289`) into `FabricPeerSupervisor`.
- Extract `WorkspaceSyncKeyManager` from `:593-799` (grant/rotation handling, pending grants, pending rotations).
- Move the DEBUG fixture launch (`:307-361`) into `DebugFixtureLauncher`.
- Remove `SessionCoordinator.openDiagnosticsAction` → `AppEnvironment.shared` (`:797`). The session emits an intent; the view handles it.
- Unify the duplicated fabric start/stop logic (`:237-254` vs `:461-477`).
- Drop the redundant `Task { @MainActor in }` wrappers after `receive(on: RunLoop.main)`.

**Tests**
- build the container in a unit test with fakes (impossible today);
- the fabric supervisor starts, stops and reconnects on exactly one path;
- sync key manager tests cover the grant/rotation flows moved from `AppEnvironment`.

**Acceptance:** `AppEnvironment` under ~300 lines; no production type references `AppEnvironment.shared`.

### STR-03: Move persistence off the main actor

| Field | Value |
| --- | --- |
| Size | M (2-3 days) |
| Depends | STR-01, DUR-01, DUR-04 |
| Deps on it | — |

**Change:** introduce `WorkspacePersistence` (serial actor) owning `WorkspaceStore` and sync state writes. `WorkspaceHost` gets an async API; the UI reads published snapshots. `WorkspaceSyncRuntime.receive` (`:178-183`) stops writing synchronously per envelope; batch persists by envelope count and on a timer, with a flush on background.

**Tests:** `@MainActor` assertion tests prove no disk write from the main actor during session start, envelope receive, or commit; a batching test proves no lost writes on flush.

**Acceptance:** no `@MainActor` code performs file or Keychain I/O on the hot paths.

### STR-04: Lease vocabulary and one authorization model

| Field | Value |
| --- | --- |
| Size | M (3 days, includes D4 rename) |
| Depends | SEC-03 |
| Deps on it | — |

**Change**
- Rename `InputLeaseManager` → `InputControlArbiter`, `leaseEpoch` → `controlEpoch` in code; introduce `capabilityEpoch` only if SEC-03 needs it. Keep wire field names until the next protocol bump (`InputProtocolV2`, `PackedPointerFrame`, `InputProtocolV2` framing), then rename together with a version bump.
- Document one authorization model: `CapabilityGrant` → `CapabilityLease` → invocation, with the Rust `airdeskd` and the Swift `CapabilityLeaseManager` referencing the same field names. The web `capability/grant.ts` is the reference implementation today.
- Remove or rename the ambiguous types: `DeviceAgentLease` and `NamespaceLeaseRegistry` become explicit (`DeviceAgentSessionAuthorization`, `NamespaceMountGrant`).

**Acceptance:** no type named `*Lease*` means "input control"; the capability grant/lease field names match across Rust, Swift, Kotlin and TypeScript (a fixture asserts the field set).

### STR-05: Report the codec fallback (D3 approved)

**Size:** S (0.5 day). **Change:** where the ADFP envelope falls back to the native codec, emit a typed `binding-unavailable` diagnostics event and increment a counter (`AirDesk/Core/CoreCutover.swift`, the Swift/Kotlin/WASM call sites). **Acceptance:** a test forces the fallback and asserts the event is recorded; the diagnostics view shows the count.

### STR-06: Single placement path

**Size:** S (1 day). **Change:** `SessionCoordinator`'s `endpointFactory` (`:228-243`) selects by `settings.runtimeChoice`. Route the live session through `RuntimeRegistry.select` with an explicit placement derived from the same settings, so placement is explainable. Keep the settings UI unchanged. **Acceptance:** the session start records a `RuntimeProviderSelection` with a rationale, and `SessionRuntimeRoutingTests` assert the same provider is chosen as today.

### STR-07: No workspace default on the live path

**Size:** XS (0.5 day). Superseded in practice by DUR-06; keep as the test-only item: assert that no session, lease or browser endpoint is created with a placeholder workspace id.

## Phase 3 — Performance and build hygiene

### HYG-01: Real readiness instead of fixed sleeps

| Field | Value |
| --- | --- |
| Size | M (2 days) |
| Depends | STR-01 |

**Change:** remove `pause(0.40)`, `pause(0.55)` and `pause(0.35)` (`SessionCoordinator.swift:1045, 1057, 1098`). Each stage awaits the real event: endpoint start returns, runtime reports ready, surface reports ready. If a minimum display time is wanted, apply it in `ConnectingView` as presentation, not in the state machine.

**Tests:** a connect flow test with a fake endpoint whose readiness is signalled explicitly proves no wall-clock dependency; connect latency drops in `PerformanceMetrics`.

**Acceptance:** no `Task.sleep` in the connection path.

### HYG-02: One source for the desktop shell bundle

| Field | Value |
| --- | --- |
| Size | M (1-2 days) |
| Depends | — |

**Change:** the iOS and Android copies have drifted (`terminal.js` 7,622 vs 7,002 lines; `winbox-preview.css` 3,159 vs 2,930; `terminal.css` 560 vs 422). Extend `web/scripts/build.mjs` to write both destinations (or write one and copy), and extend the freshness check to both. Commit the regenerated bundles as a single change with no code edits mixed in.

**Acceptance:** CI fails if either copy differs from a fresh build; `desktop-shell.yml` runs the check.

## Sequencing

| Week | Items | Why this order |
| --- | --- | --- |
| 1 | SEC-01, SEC-02, HYG-03, HYG-04, DUR-05/06 | Small, self-contained, removes a privacy leak and closes the fail-open lease defaults. |
| 2-3 | SEC-04, DUR-01, DUR-02 | Peer binding needs the strict lease model; the journal fix is a prerequisite for the off-main-actor work. |
| 3-5 | SEC-03 | Largest item and the only one needing a new ADR. Independent of the structural work. |
| 4 | DUR-03, DUR-04 | Both small and unblock UI truthfulness and sync correctness. |
| 5-8 | STR-01 → STR-02 → STR-03 | Strictly ordered: the reducer first, then the container, then the actor boundary. |
| 8-9 | STR-04 → STR-05 → STR-06 → STR-07 | Vocabulary and placement cleanup, low risk. |
| 9-10 | HYG-01, HYG-02 | Both benefit from the reducer being in place (HYG-01) and are otherwise independent. |

Total: roughly 25-30 engineering days across two to three engineers, parallelisable as marked.

## First slice (implemented; transport identity continues in SEC-04)

SEC-01 and the HYG-03 daemon gates are implemented. SEC-02's lease validation, versioning, and caller comparison are in place; transport identity remains closed by default until SEC-04 completes the authenticated peer handoff. No user decision was needed for this slice.

## What this plan does not do

- It does not re-review the web shell, Android, Cast, the display pipeline, the pairing state machines or the browser endpoint host. They need their own pass.
- It does not promote any ADR. D1 and D3 need an owner decision; ADR-031 is proposed by SEC-03.
- It makes no claim that the fabric terminal path works in production. It does not today: the Mac host does not run the daemon or the bridge.
