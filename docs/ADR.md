# Architecture Decision Records (ADRs)

Consolidated from `docs/adr/` (31 files).

<!-- source: docs/adr/README.md -->

# Architecture decision index

This index is the authoritative map of which decision is in force. An ADR's original text is historical; amendments and supersessions are recorded here and in the ADR header.

> **Execution note (2026-11-04):** Decision status is unchanged. The active implementation track is the universal compute fabric research program in `docs/planning/universal-compute-fabric-research.md`; product release sequencing is paused until its R6 decision. Research spikes may implement proposed ADRs behind flags but do not promote them.
>
> **Execution note (2026-11-06):** User direction adopts Iroh for the native peer data plane under ADR-021. The browser endpoint remains WebSocket. Product release sequencing is still paused until R6; the Iroh adapter may be implemented and tested in parallel.
>
> **Execution note (2026-11-06):** User direction also authorized foundational implementation of Android, identity, ADFP, browser-endpoint, sync/collaboration and remote-placement work. Those changes remain behind the proposed ADRs and do not promote decisions, complete qualification gates or move work into Release 1 scope. The browser AD-PAIR-1 transcript/signature/key schedule, an interactive RFC 9383 SPAKE2+ P-256 session validated against the RFC vector, a loopback browser endpoint host service with app lifecycle wiring, workspace host handoff/degraded mode and an iOS capability catalog are now implemented and tested; browser QR/PIN challenge envelopes, attempt limiting, canonical DNS-SD advertisement records and browser-side COSE_Sign1 capability grants with bounded delegation/leases, `cnf` proof-of-possession, signed revocation snapshots and provider-side request authorization exist, while the QR/PIN UI/native flow, runtime discovery adapter, revocation distribution, native invocation enforcement, a production browser page, real network transports and remote execution are still pending.
>
> **Execution note (2026-11-07):** Native AD-PAIR-1 now uses the audited OpenSSL 3.6.5 P-256 group operations under ADR-022 and its scrypt implementation under ADR-023, reproduces the RFC 9383 SPAKE2+ vector, matches the browser password-registration profile, reproduces the browser AD-PAIR-1 transcript/signature/session-key fixture and derives workspace sync keys from the pairing transport key. The QR/PIN UI, live channel-binding acquisition and automatic sync activation remain pending under ADR-011/SYNC-01.
>
>
> **Execution note (2026-11-08):** Native PIN/QR pairing now runs end to end over a dedicated Iroh `.pairing` channel, uses an authenticated `iroh-endpoint` binding for native-native sessions, records peers as pending until SAS confirmation before releasing workspace-sync keys and exposes a Settings pairing flow. `iroh-endpoint` is an extension; browser TLS exporter and DTLS certificate binding helpers exist, and both native and browser peers now derive the workspace sync key automatically from the pairing transport key after SAS, while the browser now has a concrete WebSocket signaling transport and still needs a deployed signaling service under ADR-011/SYNC-01.
> **Execution note (2026-11-09):** Android now runs native-native AD-PAIR-1 over a direct Iroh endpoint using `computer.iroh:iroh-android:1.2.0`, `relayMode = RelayMode.disabled()`, an `iroh-endpoint` channel binding, SAS confirmation and the Connect-tab host/controller flow. The binary WebSocket transport remains a fallback; no relay deployment is required for Android-iOS direct pairing. iOS already defaults to `.directOnly` with `presetMinimal`.
>
> **Execution note (2026-11-09):** ADR-024 is proposed for an additive shared Rust core behind UniFFI/WASM. No existing codec, crypto or platform implementation has moved; native paths remain until fixture equality, platform tests and rollback are demonstrated.
>
> **Execution note (2026-11-10):** ADR-025 accepts in-app ReplayKit capture of AirDesk-owned surfaces as the initial iOS host-capture path. Whole-device Broadcast Upload Extensions, macOS ScreenCaptureKit hosts and external host processes remain separately gated; no media pipeline or capture capability is implemented by this decision.
>
> **Execution note (2026-11-11):** ADR-026 records the standalone `core/airdeskd` persistent PTY daemon as a carve-out from ADR-024 while leaving SSH, local PTY and process spawning out of the shared core. Terminal ADFP payloads, bounded replay, multi-client attach and local lease enforcement are implemented and covered by Rust and Swift codec tests; a deployed transport, live-network survival and physical-device qualification remain pending.
>
> **Execution note (2026-11-12):** ADR-027 standardizes the terminal on WTerm plus the `@wterm/ghostty` WASM core after the P4-07 benchmark. `libghostty-vt` 0.6.3 is retained as a research reference only because it is a Bun/native FFI binding with no browser/WASM, DOM selection, accessibility or iOS target; the current engine remains the production path and no replacement is scheduled.
>
> **Execution note (2026-11-13):** ADR-028 accepts an operation log with `(lamport, actor, id)` ordering for workspace sync. `core/airdesk-sync` implements log merge, idempotent replay, conflict reporting, the shared operation-log fixture and a snapshot facade; UniFFI/WASM exports and the iOS/web sync cutover are in place with native fallback, while Android has no workspace sync runtime and native implementations remain.
>
> **Execution note (2026-11-13):** P3-08 adds the staged shared-core cutover. iOS, web and Android persist independent movement/envelope/pairing/sync flags with native rollback and telemetry. The iOS one-euro pointer filter and iOS/web workspace snapshot merges now run on the shared core with native fallback; envelope reports a binding fallback and pairing remains native behind independent cryptographic review. Android has no workspace sync runtime, and web/Android movement availability defaults stay off until their product loaders are wired. No duplicate implementation had been deleted at that point; the P3-09 deletion executed on 2026-12-01 (see the later execution note).
>
> **Execution note (2026-12-01):** P3-09 executed the owner-approved duplicate-code deletion (gates: shared-fixture equivalence plus rollback tag `mvp-p4-11-2026-11-13`). The legacy `protocol/rust` shim was removed (`core/airdeskd` depends on `core/airdesk-protocol` directly), and the duplicated native paths were deleted: the iOS one-euro movement filter, the iOS workspace sync merge engine/offline queue, and the iOS and Android ADFP envelope Input/Control codecs. Those call sites are core-only; a core failure surfaces as an error (or pass-through with telemetry for the movement filter) instead of a silent native fallback. Web keeps its native merge/envelope/movement paths until its product loaders wire the WASM adapters, and pairing remains native pending the recommended external audit.
>
> **Execution note (2026-11-30):** Owner ruled on every pending ADR decision. ADR-003, 004, 005, 007, 008, 009, 010, 011, 012, 013, 014, 015, 016, 017, 018, 019, 020, 026 and 029 are promoted to Accepted; each file records the outstanding qualification gates as tracked open follow-ups (including the SPAKE2+ external-audit recommendation under ADR-011/022/024). ADR-006 (remote windowing) stays Proposed as post-MVP. Product release sequencing decisions are unchanged by this promotion.
>
> **Execution note (2026-11-12):** User direction approved ADR-024 for the full shared-core boundary. The `core/` Cargo workspace and CI gate now exist with `airdesk-core`, `airdesk-protocol`, `airdesk-ffi` and `airdesk-wasm`; `core/airdeskd` remains a separate ADR-026 carve-out. P3-02/P3-03 moved packed/movement, one-euro, ADFP envelope and resource code into `core/airdesk-protocol` with legacy re-exports, P3-04 added the AD-PAIR-1 transcript/SAS/HKDF/scrypt schedule in `core/airdesk-pairing`; P3-05 added research-only RFC 9383 SPAKE2+ over P-256 with RFC-vector, `confirmV`-first, cofactor/subgroup and zeroization tests plus a non-authoritative UniFFI preview; P3-06 added generated UniFFI Swift/Kotlin bindings behind debug-only ABI smoke calls; and P3-07 added deterministic WASM smoke exports behind a browser adapter flag. P3-08 later added the staged cutover control plane and the iOS movement core path. The product owner accepted the SPAKE2+ review gate for the MVP on 2026-11-13; external independent audit remains recommended before general cutover, and every fixture-equality, platform, rollback and cutover gate remains in force.
>
> **Execution note (2026-12-02):** Product work and fabric research proceed in parallel under progressive, feature/platform-specific evidence gates. This supersedes the earlier execution notes above that paused all release sequencing until R6; those notes remain historical. R6 remains the broad architecture checkpoint, not a global implementation blocker. Hard privacy, authorization, crypto correctness, data-integrity, recovery and licensing requirements are unchanged.
>
> **Execution note (2026-12-07):** Owner approved the architecture-remediation decisions D1–D4: host-issued terminal grants (ADR-031), retain and repair the journal rather than adopt SQLite WAL, retain/report the codec fallback through a typed event and counter, and rename input leases to control tokens while preserving wire names until a protocol version bump. Implementation remains tracked in `milestones.md` M-R.

| ADR | Decision | Decision status | Implementation status | Effective note |
| --- | --- | --- | --- | --- |
| [001](001-multi-runtime-architecture.md) | Multi-runtime architecture | Accepted | Phases 1–2 implemented | Amended by ADR-005, ADR-007, ADR-013, ADR-014, ADR-016, ADR-017, ADR-018 and ADR-019 |
| [002](002-gesture-libraries-and-typescript.md) | Gesture libraries and TypeScript | Accepted | In progress | Reviewed against workspace independence; window-manager portion superseded by ADR-007 |
| [003](003-dependency-admission-and-licensing.md) | Dependency admission and licensing | Accepted | Active policy | Applies to native agents, runtime providers, transports, storage and SDKs |
| [004](004-runtime-and-execution-baseline.md) | Runtime and execution baseline | Accepted | Wanix baseline active | Wanix is the preferred portable provider; WASI 0.2 worlds are baseline, WASI 0.3 is an evaluation target and WASIX is a vendor extension |
| [005](005-display-and-transport.md) | Display profiles and transport | Accepted | Partial | Display sessions present a workspace but do not own it; sequencing amended by ADR-013/014 |
| [006](006-remote-windowing.md) | Remote windowing | Proposed | Not started | Remote windows are presentation/execution adapters; post-MVP; Xpra reattach preferred over stateless RDP |
| [007](007-winbox-and-wterm.md) | WinBox and WTerm | Accepted | Production defaults | Shell and terminal must depend on application/runtime interfaces, not Wanix internals; terminal engine standardized by ADR-027 |
| [008](008-input-and-control-protocol.md) | Input and control protocol | Accepted | Implemented, gates pending | Input source, focus owner and multi-controller arbitration added by ADR-015 |
| [009](009-workspace-persistence-and-recovery.md) | Workspace persistence and recovery | Accepted | Partial | Major amendment: desired/observed state, resource references, independent recovery domains and `lww`/`append-log`/`manual` merge metadata; single-device manifest/store/recovery and a deterministic merge-conflict corpus are implemented, cross-device sync is not |
| [010](010-airdesk-fabric-protocol.md) | ADFP semantic scope | Accepted | In progress | Major amendment: AD-RUNTIME and AD-RESOURCE active; transport bindings are versioned separately from ADFP semantics; typed header/fabric payloads and Android codec exist, module/transport coverage is pending |
| [011](011-device-identity-discovery-pairing.md) | Identity, discovery and pairing | Accepted | In progress | Device trust is separate from workspace ownership; future user identity uses WebAuthn/FIDO2; Ed25519/P-256 identity, local registry/revocation, offer validation, the browser AD-PAIR-1 transcript/signature/key schedule and an interactive RFC 9383 P-256 SPAKE2+ session, scrypt password PBKDF, QR/PIN challenge envelopes with attempt limiting and canonical DNS-SD advertisement records exist; native PIN/QR pairing, SAS confirmation, pending-until-SAS device-registry trust and known-device revoke/remove now run over Iroh with an `iroh-endpoint` binding on iOS and Android, while the runtime discovery adapter and deployed browser signaling service are pending |
| [012](012-capability-advertisement-and-authorization.md) | Capability advertisement and authorization | Accepted | In progress | Capability leases, application context, scope and revocation; descriptors, the iOS/Android local capability catalogs, lease schema and browser `COSE_Sign1` issuance/verification with ≤3-hop attenuation, `cnf` proof-of-possession, signed revocation snapshots and provider-side request authorization exist; revocation distribution and native invocation enforcement are pending |
| [013](013-multi-transport-and-connectivity.md) | Multi-transport and connectivity | Accepted | In progress | Control, data, media and presentation are separate; WebTransport is a Baseline 2026 optional candidate; Iroh/WebSocket baselines exist, WebTransport remains gated |
| [014](014-browser-endpoint-topology.md) | Browser endpoint topology | Accepted | In progress | Major amendment: browser is a presentation endpoint; local agent is a host service, not workspace authority; loopback client/policy, Swift host service and app settings/diagnostics wiring exist, production page is pending |
| [015](015-session-ownership-and-multi-controller.md) | Session ownership and multi-controller | Accepted | Not started | Major amendment: workspace ownership, session ownership and controller attachment are distinct |
| [016](016-workspace-domain-model-and-authority.md) | Workspace domain model and authority | Accepted | Not started | Workspace identity is independent of devices, runtimes and display sessions |
| [017](017-workspace-orchestration-and-runtime-providers.md) | Workspace orchestration and runtime providers | Accepted | Partial | WorkspaceOrchestrator above SessionCoordinator; provider-neutral contract; remote Wanix may be imported over 9P; local orchestration/providers exist, remote import is pending |
| [018](018-native-device-agents-and-capability-host-abi.md) | Native device agents and capability host ABI | Accepted | In progress | Devices expose capabilities through native agents; Wanix is optional; host ABI maps to its file-service/exported-device boundary; Android agent/controller and iOS identity/capability-catalog baselines exist; WIT `airdesk:host-abi@0.2.0`, fixture and check gate landed, while runtime conformance, full capability-host integration and remote invocation remain pending |
| [019](019-application-model-and-lifecycle.md) | Application model and lifecycle | Accepted | Not started | Applications are provider-neutral; manifests pin WASI worlds; remote apps select protocols via AD-CAP |
| [020](020-workspace-host-role-and-authority-handoff.md) | Workspace host role and authority handoff | Accepted | Partial | `WorkspaceHost` owns store commits, structural sequencing and orchestration; input leases stay at the display sink; handoff is explicit and `host_epoch`-fenced; quiesce/stage/activate/retire, force takeover and degraded mode are implemented and tested, while distributed transfer/lease gates remain pending |
| [021](021-iroh-native-transport.md) | Iroh native transport adoption | Accepted | In progress | Official `IrohLib` 1.2.0, iOS 17.5, explicit self-hosted relay policy, browser remains WebSocket |
| [022](022-openssl-p256-group-arithmetic.md) | OpenSSL P-256 group arithmetic for native AD-PAIR-1 | Accepted | Implemented | OpenSSL 3.6.5 via `OpenSSL-Package` 3.6.5000, isolated to P-256 group operations; CryptoKit remains the general crypto provider |
| [023](023-openssl-scrypt-password-registration.md) | OpenSSL scrypt for native SPAKE2+ password registration | Accepted | Implemented | Same pinned OpenSSL distribution; fixed scrypt profile `N=32768, r=8, p=1, dkLen=80`, browser-compatible material and P-256 reduction |
| [024](024-shared-core-and-ffi-boundary.md) | Shared core and FFI boundary | Accepted | In progress | Additive `core/` workspace and CI scaffold exist; no implementation moved, and native paths remain until fixture equality, platform tests and rollback are proven |
| [025](025-host-capture-platform.md) | Host capture and media pipeline platform | Accepted | Not started | Initial iOS path is in-app ReplayKit capture of AirDesk-owned surfaces; whole-device broadcast extension and macOS ScreenCaptureKit host remain separately gated; no zero-copy or glass-to-glass claim |
| [026](026-persistent-pty-daemon.md) | Persistent PTY daemon boundary | Accepted | In progress | `core/airdeskd` is an isolated daemon, not shared-core/FFI; additive ADFP `TerminalMessage`, bounded sequence replay, multi-client attach and local lease checks exist; deployed transport and physical/live-network gates remain pending |
| [027](027-terminal-engine-standardization.md) | Terminal engine standardization | Accepted | WTerm + Ghostty WASM production | WTerm remains the renderer and `@wterm/ghostty` 0.5.7 the production core; `libghostty-vt` is a research reference only because it is a Bun/native FFI binding without browser, selection, accessibility or iOS support |
| [028](028-operation-based-workspace-sync.md) | Operation-based workspace sync | Accepted | Core implemented | `core/airdesk-sync` merges globally identified operations in `(lamport, actor, id)` order, projects them through existing metadata and exposes a snapshot facade; UniFFI/WASM exports and the iOS/web cutover use the P3-08 flags with native fallback, while Android has no sync runtime and native removal remains gated |
| [029](029-unkernel-linux-abi-execution-provider.md) | unkernel as a Linux-ABI execution provider | Accepted | Research trial | Two passing S6 runs recorded (boot ~95–111 ms, exec RTT p50 ~2 ms, `apk add` works); provider stays in `research/unkernel-probe/` pending GPL licensing review, offline distro-hosting decision and snapshot/PTY-resize measurements; not a Wanix replacement |
| [030](030-airdeskd-fabric-bridge.md) | Iroh channel bridge for the persistent terminal daemon | Accepted | Host-side terminal fabric (P5-04) | Adds `airdeskd-fabric` binary and admits `iroh =1.4.1` into the airdeskd carve-out; bridge is a dumb Iroh↔Unix-socket pipe, leases/replay stay in the daemon; verified by `tests/fabric_bridge.rs` over an in-process Iroh pair |
| [031](#adr-031-provider-issued-terminal-grants) | Provider-issued terminal grants and remediation rulings | Accepted | Implementation in progress | The host daemon issues signed terminal grants after peer authentication; D2–D4 remediation choices are owner-approved as recorded in the execution note above |

## Effective decisions

- **Primary domain object:** the workspace, independent of devices, runtimes and display sessions.
- **MVP sequencing:** stabilize the native personal workspace first, then add the device fabric, then universal display endpoints.
- **Orchestration:** `WorkspaceOrchestrator` owns workspace lifecycle, placement and reconciliation above `SessionCoordinator`.
- **Runtime:** Wanix is the preferred portable provider; WASI 0.2 worlds are baseline, WASI 0.3 is an evaluation and WASIX is a vendor extension.
- **Devices:** native agents expose capabilities; a device is useful without Wanix; remote namespaces may be imported over 9P.
- **Transport:** WebSocket is the browser baseline; Iroh is the native peer data plane under ADR-021 with direct-first, explicit self-hosted relay policy; WebTransport remains an optional Baseline 2026 candidate.
- **Persistence:** device-local first; fields declare `lww`, `append-log` or `manual`; ADR-028 adds a shared-core operation log ordered by `(lamport, actor, id)` for future convergence; encrypted cross-device synchronization is later; CRDTs are shared-document only.
- **Display:** a display session, including a browser endpoint, presents a workspace but is not its authority; browser starts single-threaded. Initial iOS host capture is in-app ReplayKit capture of AirDesk-owned surfaces; whole-device broadcast and macOS ScreenCaptureKit hosts are separate gated paths.
- **Identity:** Ed25519 default with P-256 fallback; device trust is not workspace ownership or collaboration; future user identity uses WebAuthn/FIDO2; native AD-PAIR-1 uses isolated OpenSSL P-256 group operations under ADR-022, with browser-compatible QR/PIN challenge envelopes, PIN attempt limiting and a headless initiator/responder coordinator in `PairingCode.swift` and `PairingCoordinator.swift`.
- **Capabilities:** scoped, time-bounded, revocable leases; advertisement is not permission.
- **Input:** multiple controllers may attach; one keyboard focus owner at a time; this is not multi-user collaboration.
- **Persistent terminal:** `core/airdeskd` is a standalone, locally protected daemon outside the shared core/FFI boundary; terminal attachment uses additive ADFP `TerminalMessage` frames, bounded sequence replay, explicit client lifecycle and local lease checks. It does not own workspace authority, identity or transport authentication.
- **Shared core:** ADR-024 is accepted for an additive Rust workspace under `core/`; platform I/O and authority stay native, and no component may cut over until fixture equality, platform tests and rollback are proven.

## Delivery phase and lineage

Phase is a planning label. It does not change decision or implementation status.

| Phase | Meaning | Records |
| --- | --- | --- |
| Phase 1 baseline | Describes behavior the shipped app is built around; implementation status is per ADR | ADR-001 – ADR-009 |
| Phase 2/3 target | Describes the device-fabric architecture; foundations are in progress behind proposed ADRs | ADR-010 – ADR-020 |

Lineage is recorded explicitly so a fabric ADR cannot silently redefine a baseline decision:

- ADR-010 (ADFP) extends ADR-008 (input/control wire protocol).
- ADR-013 and ADR-014 extend ADR-005 (display and transport) and build on ADR-011/012.
- ADR-015 and ADR-016 extend ADR-009 (workspace persistence and recovery).
- ADR-017 and ADR-018 extend ADR-001 and ADR-004 (runtime and execution).
- ADR-019 extends ADR-006 and ADR-007 (remote windowing and shell/terminal).
- ADR-020 extends ADR-009, ADR-012, ADR-015, ADR-016 and ADR-017 (host role and authority handoff).

CI verification gates referenced by the records:

- `.github/workflows/ios.yml` — iOS build and unit tests.
- `.github/workflows/desktop-shell.yml` — TypeScript build, artifact-diff gate, dependency/SBOM check, `flatc --conform` and generated-binding drift.
- `AirDeskTests/`, `AirDeskUITests/`, `web/test/` — behavior suites cited by each Phase 1 record.
- Phase 2/3 records remain `Proposed` until their protocol fixtures and qualification gates exist; the phase label does not promote them to `Accepted`.

## Status rules

- **Decision status** records whether the architecture choice is accepted.
- **Implementation status** records whether the code and qualification gates are complete.
- An ADR is not promoted to Accepted solely because code exists or because the blueprint references it.
- Amendments do not rewrite history; they add a note here and in the ADR header.
- A proposed ADR may be implemented behind a flag while its gates remain open.

---

<!-- source: docs/adr/001-multi-runtime-architecture.md -->

# ADR-001: Multi-runtime desktop architecture

- **Status:** Accepted — revised 2026-11-03 for workspace-centric architecture
- **Date:** 2026-10-28
- **Updated:** 2026-11-03
- **Scope:** Workspace, orchestration, runtime and presentation boundaries; iOS/iPadOS, Cast, Android, browser and future devices
- **Implementation:** Phases 1–2 implemented and simulator-verified 2026-10-28; receiver hardware validation pending
- **Supersedes:** None
- **Amended by:** ADR-004 (runtime providers), ADR-005 (display/transport), ADR-007 (window manager), ADR-013 (transport planes), ADR-014 (browser endpoint), ADR-015 (ownership layers), ADR-016 (workspace authority), ADR-017 (orchestration), ADR-018 (device agents), ADR-019 (application model)
- **Related:** ADR-002, ADR-003, ADR-004, ADR-005, ADR-007, ADR-008, ADR-009, ADR-013, ADR-014, ADR-015, ADR-016, ADR-017, ADR-018, ADR-019

## Revision 2026-11-03 — workspace-centric architecture

The revised blueprint supersedes the Cast-first and Wanix-only assumptions in this ADR.

The authoritative model is:

- the workspace is the persistent logical environment;
- `WorkspaceOrchestrator` coordinates workspace lifecycle, devices, capabilities and execution placement;
- `SessionCoordinator` manages display sessions and controller attachment only;
- native agents expose device capabilities;
- native, Wanix and browser execution are runtime providers;
- a display session, including Cast or a browser endpoint, presents a workspace but does not own it.

The detailed Cast, Android and profile sections below remain useful implementation history where they do not contradict ADR-016 through ADR-019.

## Review summary

The original direction is sound: separate runtime placement from presentation and input,
make Cast receiver-hosted, and defer desktop video streaming until a real use case
requires it. The main risks were underspecified lifecycle and protocol contracts rather
than the high-level choice.

This revision makes the following changes explicit:

1. Separates a display profile (a resolved combination of independent axes) from the
   runtime, display, and input abstractions themselves.
2. Separates runtime capabilities from display/input capabilities; the original
   `DisplayCapabilities` mixed these concerns.
3. Defines a single session lifecycle, a runtime factory seam, and clear ownership
   boundaries so Cast never starts a local runtime accidentally.
4. Tightens Cast protocol semantics: negotiated protocol versions, session generation,
   readiness, idempotent control messages, input acknowledgements, reconnect
   reconciliation, and bounded message validation.
5. Makes input delivery explicitly at-most-once across reconnects unless the receiver
   confirms otherwise. Acknowledgements are diagnostic/flow-control signals, not
   permission to blindly replay clicks or key events.
6. Treats receiver persistence and capability reports as observed facts, not assumptions.
   A reported storage API does not prove durable workspace persistence.
7. Adds testable acceptance criteria and a phased implementation order that keeps Android
   and remote streaming out of the critical Cast fix.

## Context

AirDesk currently assumes that exactly one Wanix runtime lives on the iOS device.
`SessionCoordinator.performConnection` creates a local runtime and loads the local
`DesktopSurface`, even when the selected target is a Google Cast receiver. The receiver
also runs its own shell, so a Cast session can start two runtimes.

Runtime placement, display target, and input routing are only partially separated. This
couples connection setup to local runtime creation and makes receiver-hosted Cast, Android
standalone rendering, and future remote execution harder to add safely.

The architecture must support:

1. Wanix running on the iOS/iPadOS device, presented on the phone or a supported external
   display.
2. Wanix running on a Cast receiver, controlled by the phone.
3. Wanix running on an Android device, with the desktop presented on its own screen or an
   attached display.
4. A future remote Wanix runtime, potentially with a separate frame transport.

The design must not imply that every device/display combination is supported. A profile is
valid only when the selected runtime, display path, and input path are available and their
capabilities are sufficient.

## Decision

1. **Workspace is independent of device, runtime and display.** Workspace identity,
   desired state and persistence authority are defined by ADR-016. A runtime binds to a
   workspace; it does not define it. A display session presents a workspace; it does not
   own it.
2. **Orchestration is above session management.** `WorkspaceOrchestrator` owns workspace
   lifecycle, device and capability resolution, runtime selection, placement and
   reconciliation. `SessionCoordinator` owns display sessions, controller attachment and
   presentation-session state. See ADR-017.
3. **Native devices participate through agents.** Every participating platform exposes
   capabilities through a native `DeviceAgent`. Wanix does not replace native platform
   integration, and a device must be useful without Wanix. See ADR-018.
4. **Runtime location, display target and input route remain independent axes.** Resolve
   them into a `DisplayProfile` before connecting. The controller UI may render
   capabilities and status, but must not branch its layout on runtime location or infer
   workspace authority from the active endpoint.
5. **Native, Wanix and browser execution are providers.** Wanix is the preferred portable
   provider, not the only runtime. Native execution is first-class. Browser execution is a
   provider and presentation path. See ADR-004 and ADR-017.
6. **A display endpoint is not the workspace authority.** This applies to Cast, external
   displays, browser endpoints and future TV endpoints. Cast may host an execution
   provider, but the logical workspace remains governed by ADR-016.
7. **Platform validation is path-specific.** Apple TV/AirPlay validates external-scene and
   mirroring behavior; USB-C/HDMI validates wired display behavior; Cast hardware validates
   its receiver-hosted provider; browser endpoints validate loopback hosting, isolation and
   direct data. These are not interchangeable tests.
8. **Fail closed on invalid or unsupported remote messages.** Protocol version, message
   shape, session identity/generation, capability and input values are validated at the
   receiving boundary.

## Consequences

### Positive

- The normal Cast path needs no desktop video encoder.
- Workspace identity survives device, runtime and display changes.
- The controller can remain mostly target-agnostic while still exposing target-specific
  capabilities and recovery state.
- Native execution can serve platform functionality without requiring Wanix.
- Android and browser endpoints can reuse shell assets and protocol schemas without
  reusing iOS display code.
- A future streamed target can add a frame transport without forcing frame delivery into
  the runtime-control interface.

### Negative and trade-offs

- A workspace store must be independent of any receiver or browser endpoint.
- Receiver CPU, memory, WASM support, browser APIs, storage behavior, and lifecycle must be
  tested on actual hardware.
- iOS and Android require platform-specific display and agent implementations.
- `WorkspaceOrchestrator` and `SessionCoordinator` must have explicit lifecycle and
  reconciliation tests.
- A common input schema does not guarantee identical input semantics across all runtimes;
  unsupported events must be rejected or reported rather than silently reinterpreted.

## Non-goals

- WebRTC, VideoToolbox, or remote framebuffer implementation.
- RDP/RAIL or remote application-window streaming.
- General-purpose transport/plugin framework.
- Cross-device workspace synchronization or migration.
- Guaranteed background execution by iOS or a Cast receiver.
- Full Android implementation details in this ADR.
- Making a display session or runtime provider the workspace authority.

## Target model

```text
WorkspaceOrchestrator
  ├─ WorkspaceStore        desired state, revisions and recovery metadata
  ├─ RuntimeRegistry       provider availability and capabilities
  ├─ DeviceRegistry        device agents and capability sources
  ├─ CapabilityResolver    required capabilities -> authorized providers
  └─ SessionCoordinator
       ├─ ProfileResolver  requested target + discovered capabilities -> DisplayProfile
       ├─ RuntimeEndpoint  start / input / control / state / stop
       ├─ DisplayCoordinator local iOS scene and surface presentation only
       └─ InputTransport    local or remote delivery of normalized InputEvent
```

`DisplayProfile = RuntimeLocation + DisplayTarget + InputRoute + required capabilities`

The axes are independent types, but not every Cartesian-product combination is valid.
`ProfileResolver` must reject invalid combinations with a typed error rather than relying
on UI conditionals.

| Profile | Runtime location | Display target | Input route | Runtime/workspace relationship |
| --- | --- | --- | --- | --- |
| Preview | iOS device | Phone | Local surface | iOS runtime binds to workspace |
| iOS extended | iOS device | External scene | Local surface | iOS runtime binds to workspace |
| iOS mirrored | iOS device | Mirrored phone | Local surface | iOS runtime binds to workspace |
| Cast | Cast receiver | Cast receiver | Cast channel | Receiver hosts a runtime provider; workspace authority is ADR-016 |
| Android standalone | Android device | Android activity / `Presentation` | In-process | Android runtime binds to workspace |
| Future remote | Remote host | Local stream or remote display | Remote channel | Remote provider, explicit placement and authority |

The phone may retain the client-side session identifier and controller state while
connected to Cast, but no display endpoint owns workspace identity. Do not describe
receiver or browser storage as synchronized workspace state.

## Proposed types and boundaries

These are illustrative contracts; adapt names to existing project types rather than
introducing duplicate enums or wrappers unnecessarily.

> Implementation note: the project already has a `RuntimeCapabilities` type with desktop,
> terminal, filesystem, and similar feature flags. Do not declare a second Swift type with
> the same name. Extend or rename the existing feature-capability type, then add the
> lifecycle/persistence capabilities described below under a distinct name if both are
> needed.

```swift
enum RuntimeLocation: String, Codable, Sendable {
    case phone
    case castReceiver
    case androidDevice
    case remote
}

enum DisplayTarget: String, Codable, Sendable {
    case phone
    case externalScene
    case mirroredPhone
    case castReceiver
    case androidPresentation
    case stream
}

enum InputRoute: String, Codable, Sendable {
    case localSurface
    case castChannel
    case inProcess
    case remoteChannel
}

struct DisplayProfile: Equatable, Sendable {
    let runtime: RuntimeLocation
    let target: DisplayTarget
    let input: InputRoute
}

enum PersistenceMode: String, Codable, Sendable {
    case opfs
    case indexedDB
    case memory
    case unknown
}

struct RuntimeCapabilities: Codable, Equatable, Sendable {
    var supportsWorkspaceSelection: Bool
    var supportsSuspendResume: Bool
    var persistence: PersistenceMode
}

struct InputCapabilities: Codable, Equatable, Sendable {
    var supportsPointer: Bool
    var supportsKeyboard: Bool
    var supportsTextInput: Bool
}

struct DisplayCapabilities: Codable, Equatable, Sendable {
    var width: Double
    var height: Double
    var scale: Double?
    var supportsExternalPresentation: Bool
}
```

Capability models should reflect actual existing project requirements. Do not add fields
that no caller consumes. Runtime capabilities, input capabilities, and display capabilities
are reported separately; combine them only in the resolved profile or diagnostics view.

`ProfileResolver` is a pure function over the requested target and discovered platform/
device capabilities. It must return either a valid profile or a typed resolution error. The
controller can display capability labels, but its layout must not depend on
`RuntimeLocation`.

## Runtime seam

`DesktopRuntime` remains the local Wanix adapter interface; Puter is removed per ADR-004.
Add a session-facing endpoint so the coordinator can control local and receiver-hosted
runtimes through one lifecycle contract.

```swift
struct RuntimeContext {
    var sessionId: String
    var workspace: Workspace
    var appearance: String
}

enum RuntimeControl {
    case workspace(Workspace)
    case appearance(String)
    case suspend
    case resume
    case shutdown
}

@MainActor
protocol RuntimeEndpoint: AnyObject {
    var location: RuntimeLocation { get }
    var state: RuntimeState { get }
    var capabilities: RuntimeCapabilities { get }
    var onStateChange: ((RuntimeState) -> Void)? { get set }

    func start(context: RuntimeContext) async throws
    func send(_ event: InputEvent)
    func sendControl(_ control: RuntimeControl)
    func stop() async
}
```

The production implementation should use project-native types for `RuntimeState`,
`Workspace`, and `InputEvent`. If a transport needs serializable representations, define
protocol DTOs at the transport boundary; do not assume an in-memory Swift model is a wire
format.

Implementations:

- `LocalRuntimeEndpoint`: wraps `SurfaceRuntimeHost` and `DesktopRuntime`.
  `WanixRuntimeAdapter` remains an implementation detail; `PuterRuntimeAdapter` is removed.
- `CastRuntimeEndpoint`: starts/resumes a receiver session, waits for the receiver's
  readiness handshake, sends input/control messages, and maps receiver state/errors into
  `RuntimeState`.
- `AndroidRuntimeEndpoint`: future implementation for the Android-owned runtime; it is not
  part of the Cast fix.
- `RemoteRuntimeEndpoint`: future implementation only after a remote use case and its
  security/transport model are selected.

`SessionCoordinator` obtains an endpoint from a small factory keyed by the resolved profile.
Do not build a generic dependency-injection or transport-plugin framework for this. Do not
add `sendFrame` to `RuntimeEndpoint`; a future `FrameTransport` is an independent concern.

## Session lifecycle and ownership

Use one session lifecycle with target-specific states/details rather than a separate,
partially overlapping state machine for every transport. Exact enum names may follow the
existing code, but transitions must be testable.

```text
idle
  -> resolvingProfile
  -> connecting
  -> startingRuntime / waitingForReceiverReady
  -> ready
  -> recovering
  -> ready | failed | ending
  -> ended
```

Required invariants:

- Resolve and validate the profile before creating a runtime or attaching a desktop
  surface.
- A Cast profile must never create `LocalRuntimeEndpoint`, `DesktopRuntime`, or a local
  `DesktopSurface` runtime.
- `ready` means the selected runtime has acknowledged that it is ready to accept input; a
  loaded web page or connected Cast session alone is insufficient.
- Input is routed to the endpoint selected for the active profile; multiple controllers may
  attach to that display session under ADR-015.
- Ending a session stops input immediately. Runtime shutdown and receiver retention are
  explicit lifecycle decisions, not side effects of UI dismissal.
- All asynchronous completions must be checked against the active session ID/generation so
  a late callback from a previous connection cannot mark a newer session ready.
- `stop()` and `sessionEnd` must be idempotent. Repeated disconnect/cleanup callbacks must
  not double-release or restart resources.

## Disconnect and resume policy

For Cast, the receiver may keep its runtime alive for a short, bounded grace period after
sender disconnect, if the platform lifecycle permits it. The initial grace period should
be configurable and measured; do not promise persistence across receiver restarts or
process termination.

On reconnect:

1. Reconnect to the receiver and verify protocol compatibility.
2. Send `sessionResume` with the same session ID and the last acknowledged input sequence,
   plus the client session generation/token described by the protocol.
3. Receiver responds with current runtime state and its last accepted input sequence.
4. Reconcile state. Do not replay pointer/key/button events whose execution status is
   ambiguous. If the receiver no longer has the session, start a new receiver session and
   report that continuity was lost.

Local-runtime recovery may retain the existing four-attempt exponential backoff, provided
attempts are cancelled on session end and stale completions are ignored.

## Display seam

`DisplayCoordinator` remains responsible for iOS scene discovery, mirroring detection, and
external `UIWindow` management. It must not choose or instantiate the runtime.

- For local iOS targets, it attaches/detaches `DesktopSurface` after the profile has
  selected a local endpoint.
- For Cast, there is no local desktop attachment; the receiver owns presentation.
- For Android, the Android activity/`Presentation` owns presentation.
- `DisplayModeResolver` remains the pure source of truth for local iOS mode resolution.

Do not force every target into a common `present(view:)` protocol. The shared layer is
profile selection, session lifecycle, capability reporting, and input semantics—not
rendered content.

## Input contract

`InputTransport` is already close to the required boundary. Extract the current nested
`SessionInputTransport` if useful and use `InputRoute` for route selection. Keep
transport-specific delivery details out of the controller UI.

Rules:

- Pointer coordinates are normalized to `0...1` in a documented viewport coordinate space.
  Define whether the origin is top-left and how letterboxing/rotation is handled; convert
  to receiver coordinates at one boundary only.
- Every input event has a session ID/generation and monotonically increasing sequence
  number. Sequence numbers must not be reused within a session generation.
- Pointer-move events may be coalesced. Button transitions, key-down/key-up, text commits,
  and other state-changing events must not be coalesced in a way that changes semantics.
- The receiver validates event type, coordinate range, payload size, and sequence/session
  identity before dispatch.
- An ack reports the highest contiguous sequence accepted by the receiver. This is the v2
  format; the receiver may aggregate the shell's current per-event acknowledgements into
  `lastAcceptedInputSeq` before forwarding it.
- Missing acknowledgements are diagnostics and may trigger reconnect/reconciliation. They
  do not authorize blind replay of potentially non-idempotent input.
- Input queue length and payload sizes are bounded. When backpressured, coalesce pointer
  moves first and surface a recoverable error if non-coalescible events cannot be
  delivered.
- Text input is a text-commit operation, not an implicit simulation of arbitrary keyboard
  events. Keep keyboard events and text commits distinct.
- Cast input uses `urn:x-cast:com.airdesk.input`. Control/session state uses
  `urn:x-cast:com.airdesk.control`.

## Cast protocol v2

The existing `CastControlMessage` is version 1 and sends session/appearance/workspace.
Version 2 adds a readiness handshake, capabilities, runtime state, acknowledgements, and
resume reconciliation. Treat these payloads as protocol examples; implement typed DTOs and
shared test vectors rather than constructing unvalidated dictionaries throughout the
codebase.

### Protocol rules

- The sender and receiver negotiate supported protocol versions at session start. Reject
  unsupported major versions with a structured error; ignore unknown optional fields for
  the same compatible major version.
- Every session-scoped message includes `sessionId` and a monotonically increasing
  `generation` or equivalent session epoch. Reject stale generations and mismatched session
  IDs.
- Every message has a bounded serialized size and a known type. Validate required fields and
  types before acting.
- Control operations that may be retried (`sessionStart`, `sessionResume`, `appearance`,
  `workspace`, `sessionEnd`) must be idempotent or carry an operation ID so duplicate
  delivery is safe.
- The receiver must not claim durable persistence merely because OPFS/IndexedDB is
  available. `persistence` describes the storage mode actually selected by the runtime;
  durability and backup are separate properties.
- Error messages use stable machine-readable codes plus safe diagnostic text. Never send
  filesystem paths, secrets, or unfiltered exception details to the controller.

### Sender to receiver

```json
{
  "version": 2,
  "type": "sessionStart",
  "sessionId": "session-...",
  "generation": 1,
  "operationId": "op-...",
  "workspace": "default",
  "appearance": "dark",
  "protocol": { "input": 1, "control": 2 }
}
```

```json
{
  "version": 2,
  "type": "sessionResume",
  "sessionId": "session-...",
  "generation": 1,
  "lastAckedInputSeq": 421
}
```

Also supported: `appearance`, `workspace`, `sessionEnd`, `ping`. Each state-changing
control should include an `operationId` where duplicate delivery could otherwise repeat a
side effect.

### Receiver to sender

```json
{
  "version": 2,
  "type": "ready",
  "sessionId": "session-...",
  "generation": 1,
  "receiverVersion": "1",
  "width": 1920,
  "height": 1080,
  "persistence": "opfs",
  "capabilities": {
    "pointer": true,
    "keyboard": true,
    "textInput": true,
    "desktopWindows": true
  },
  "lastAcceptedInputSeq": 0
}
```

Also supported: `state`, `viewport`, `ack`, `notice`, `error`, `pong`. The exact ack
payload must follow the single acknowledgement model chosen for the input contract.

## Readiness and recovery semantics

- The receiver sends `ready` only after the runtime is initialized and can accept input; it
  must not infer readiness from iframe load alone.
- The sender marks the session ready only after receiving a valid `ready` for the active
  session ID/generation.
- Receiver `state` messages drive Cast runtime state on the phone. State messages from stale
  sessions are ignored.
- `sessionEnd` disables input immediately. The receiver may retain the runtime during the
  bounded reconnect grace period, then stop it.
- On resume, the receiver reports whether the same runtime/session was recovered and its
  last accepted input sequence. If not recoverable, return a specific error or require a
  new `sessionStart`; do not silently pretend continuity.
- `ping`/`pong` may support liveness diagnostics but are not proof that the runtime is
  healthy or ready.

## Receiver shell bridge

The shell currently posts `ready`, `viewport`, `ack`, `state`, `notice`, and `error` to the
native `WKScriptMessageHandler`. Inside the receiver iframe there is no native handler, so
those messages do not reach `receiver.js` through that path.

Add an explicit receiver host mode to `bridge.js`:

- `?host=cast` selects the Cast receiver bridge path instead of the native WebKit message
  handler.
- `post()` uses `window.parent.postMessage(message, expectedOrigin)` with an explicit,
  configured target origin; do not use `*` for a privileged control channel.
- `receiver.js` listens for messages from the expected iframe window and expected origin,
  validates schema and active session ID/generation, then forwards valid messages over the
  control channel.
- The receiver sets `host=cast` on the iframe URL and configures the expected origin from
  trusted deployment configuration.
- If the shell and receiver are same-origin, still validate `event.source` and message
  shape. If cross-origin, configure the exact allowed origin.
- Never treat a `postMessage` event as trusted solely because its payload contains a
  valid-looking `sessionId`.

This bridge is required for truthful `ready`, `ack`, and runtime-state behavior. Without
it, the receiver must not claim the sender has received those signals.

## Profile resolution and connection flow

Resolve the requested target before runtime creation:

```text
requested target + discovered device/display capabilities
  -> ProfileResolver
  -> valid DisplayProfile or typed error
  -> RuntimeEndpointFactory
  -> endpoint.start(context)
  -> endpoint reports ready
  -> attach local presentation if the profile requires it
  -> ready
```

Initial profile mapping:

```text
preview                 -> phone runtime + phone target + local surface
external/wired/AirPlay  -> phone runtime + resolved local display target + local surface
Cast                    -> Cast receiver runtime + Cast target + Cast input channel
future Android          -> Android runtime + Android presentation + in-process input
future remote           -> remote runtime + explicitly selected input/frame paths
```

Do not infer all AirPlay targets as extended or mirrored without consulting the existing
`DisplayModeResolver`. Keep local mode resolution behavior unchanged during the
seam-extraction phase.

For Cast:

```text
idle -> resolvingProfile -> connecting -> waitingForReceiverReady -> ready
                                                    |                  |
                                                    v                  v
                                                  failed           recovering
                                                                       |
                                                               ready / failed
```

Cast must not start local Wanix as a fallback. If the receiver cannot run the runtime, show
a receiver-specific failure and offer a separately initiated local-preview action only if
product behavior explicitly allows it. Never silently change runtime authority under an
active session.

## File-level implementation plan

### Phase 0 — Contract and baseline

- Keep this ADR as the source of architecture decisions.
- Capture current behavior in tests before refactoring: preview, extended, mirrored, Cast,
  reconnect, and runtime teardown.
- Document the receiver hosting URL, configured origins, registered Cast application ID,
  and protocol channel names separately from the ADR. Do not invent deployment values.
- Define typed protocol DTOs and shared JSON test vectors for the sender and receiver.

### Phase 1 — Extract seams without behavior change

Potential new files (adapt to existing layout and avoid duplicate types):

- `AirDesk/Models/DisplayProfile.swift`: axis enums, profile, and pure profile resolution.
- `AirDesk/Runtime/RuntimeEndpoint.swift`: `RuntimeContext`, `RuntimeControl`,
  `RuntimeEndpoint`.
- `AirDesk/Runtime/LocalRuntimeEndpoint.swift`: wraps `SurfaceRuntimeHost` and
  `DesktopRuntime`.
- `AirDesk/Input/SessionInputTransport.swift`: extract the current nested transport and use
  `InputRoute`.

Likely changed files:

- `AirDesk/Session/SessionCoordinator.swift`: resolve profile first; own an endpoint rather
  than directly owning `(any DesktopRuntime)?`; guard asynchronous callbacks by session
  ID/generation.
- `AirDesk/App/AppEnvironment.swift`: wire endpoint factory and Cast control callbacks.
- `AirDesk/Display/DisplayModeResolver.swift`: add tests but preserve current resolution
  behavior.
- `AirDesk/Models/DisplayDevice.swift`: add only metadata needed by profile resolution.
- `project.yml`: run `xcodegen generate` after adding files.

Tests:

- `DisplayProfileTests`: valid/invalid target combinations resolve deterministically.
- `SessionRuntimeRoutingTests`: preview/extended/mirrored use `LocalRuntimeEndpoint`.
  Phase 1 preserves the existing Cast compatibility path; the no-local-runtime assertion
  moves to Phase 2.
- Existing `DisplayModeResolverTests`, `InputDispatcherTests`, and recovery tests remain
  green.
- Add stale-callback and idempotent-stop tests.

### Phase 2 — Receiver-hosted Cast

Potential new files:

- `AirDesk/Cast/CastRuntimeEndpoint.swift`
- `AirDesk/Cast/CastProtocol.swift` (or extend `CastMessage.swift` with typed v2 envelopes)

Likely changed files:

- `AirDesk/Session/SessionCoordinator.swift`: remove local runtime creation for Cast; wait
  for valid receiver `ready`; use receiver state for recovery.
- `AirDesk/Cast/CastSessionCoordinator.swift`: expose control receive, ready/state/error
  callbacks, and resume reconciliation.
- `AirDesk/Cast/GoogleCastAdapter.swift`: parse control messages in addition to input
  messages.
- `AirDesk/Cast/CastMessage.swift`: add v2 types or migrate to `CastProtocol`.
- `AirDesk/Input/InputEvent.swift`: add the session generation field with a backward-
  compatible decode default, then validate it at the input boundary.
- `AirDesk/Resources/DesktopShell/bridge.js`: add the explicit `host=cast` parent-message
  path.
- `CastReceiver/receiver.js`: validate bridge messages; send `ready`; forward
  `ack`/`state`/`viewport`/`error`; handle resume; reject incompatible versions.
- `CastReceiver/README.md`: document protocol, lifecycle, persistence limitations, and
  origin configuration.

Tests:

- `CastProtocolTests`: encode/decode valid messages; reject malformed payloads, unsupported
  versions, stale generations, and mismatched sessions.
- Extend `CastSessionCoordinatorTests`: handshake, duplicate control messages, receiver
  ready, disconnect, resume, runtime-lost recovery, and teardown.
- Receiver JavaScript tests/smoke test: shell ready and input ack reach the sender only
  through the configured bridge.
- Native test: a Cast session does not create a local `DesktopSurface` runtime.
- `SessionRuntimeRoutingTests`: Cast never uses `LocalRuntimeEndpoint`.
- Input tests: sequence handling, pointer-move coalescing, and no blind replay of ambiguous
  state-changing events.

### Phase 3 — Android standalone (separate milestone)

- Decide repository placement only when Android implementation begins.
- Reuse shell assets and versioned input/control schemas where appropriate.
- Implement Android controller UI and an activity/`Presentation` for the desktop.
- Use an in-process input bridge for a local HDMI path; no network transport is required for
  that path.
- Validate WebAssembly and persistence support on actual target devices before claiming
  parity.
- Add Android Cast receiver support only if a separate product requirement justifies it.

### Phase 4 — Hardware validation and diagnostics

- iOS external display: test wired display dimensions, orientation, disconnect/reconnect,
  and local runtime teardown.
- AirPlay/Apple TV: test external-scene and mirroring paths independently; include
  1080p/4K where supported.
- Google Cast: test discovery, receiver startup, runtime CPU/memory, WASM behavior, actual
  persistence after reload/restart, input latency, background/foreground, disconnect grace
  period, reconnect, and runtime loss.
- Android: test display discovery, activity/`Presentation` lifecycle, WebView WASM and
  storage APIs.
- Record runtime location, profile, receiver version, protocol version, readiness latency,
  input ack latency, recovery outcome, and persistence mode in diagnostics. Avoid logging
  sensitive input payloads.
- Mark a capability as verified only after the relevant hardware test has passed.

## Security and privacy

- Validate protocol version, session ID/generation, message shape, size limits, and
  `InputEvent.validated()` at the receiver boundary. Keep native input validation as the
  single native gate and add equivalent receiver-side validation.
- Scope Cast custom-channel messages to the active Cast session, but do not treat channel
  scoping as user authentication or authorization for arbitrary receiver APIs.
- Restrict `postMessage` by exact origin and source window; do not expose receiver control
  namespaces to arbitrary web origins.
- Avoid placing long-lived secrets in protocol messages or URLs. Use platform-supported
  session mechanisms where available and document the actual trust boundary of Cast
  pairing/session ownership.
- A future remote transport requires an explicit pairing/authentication model, TLS,
  authorization, replay protection, and threat review before it is enabled.
- Bound event queues and message sizes to limit resource exhaustion. Do not forward
  unfiltered runtime errors or filesystem details to the controller.
- Do not log raw keyboard/text content by default. Diagnostics should use event types,
  sequence numbers, timing, and error codes.

## Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Cast receiver cannot run Wanix within CPU/memory limits | Spike early on real hardware; keep receiver shell minimal; define a supported capability floor and fail clearly below it |
| Receiver storage is ephemeral or not durable across restart | Report the actual storage mode; test reload/restart; describe workspace loss honestly; add snapshots only as a separately scoped feature |
| Cast control/input channel drops | Explicit ack semantics, bounded queues, resume reconciliation, visible recovery UI; never blindly replay ambiguous input |
| A late callback revives an ended session | Check session ID/generation at every async callback and test stale callbacks |
| `postMessage` bridge is spoofable or misconfigured | Exact target origin, source-window validation, schema validation, no wildcard origin for control messages |
| AirPlay external-scene behavior varies | Hardware matrix; keep mirroring fallback where supported; do not infer one mode from another |
| Android WebView lacks required APIs | Validate WebAssembly, OPFS/IndexedDB, and external display behavior on target devices before committing to parity |
| Transport abstraction becomes over-generalized | Keep the endpoint contract small; do not add a generic plugin registry or frame API prematurely |
| Protocol drift between iOS and receiver | One versioned schema document, typed DTOs, shared test vectors, compatibility tests |

## Acceptance criteria

### Phase 1 — Seam extraction

- Existing preview, AirPlay, wired, and mirroring behavior is unchanged.
- Profile resolution is deterministic and tested for supported and rejected combinations.
- Asynchronous callbacks from a stale session cannot alter the active session.
- `xcodegen generate` succeeds and the full iOS test suite passes.

### Phase 2 — Receiver-hosted Cast

- A Cast session starts no local Wanix runtime and attaches no local desktop surface.
- Receiver `ready` is required before the controller marks the session ready.
- Protocol messages with invalid versions, malformed fields, mismatched session IDs, or
  stale generations are rejected.
- Input acknowledgements have one documented meaning; reconnect does not blindly replay
  ambiguous input.
- Resume either recovers the same receiver session with reconciled state or explicitly
  reports that continuity was lost.
- Session end immediately disables input and cleanup is idempotent.
- Shell-to-receiver bridge messages use the configured origin and are covered by tests.
- README/backlog claims match verified hardware behavior.

### Later Android/remote milestones

- Android implementation is not considered complete until its runtime, presentation, and
  persistence behavior pass a device matrix.
- Remote streaming is not considered supported until frame transport, security,
  performance, and failure recovery have a separate ADR and acceptance suite.

## Open questions

1. Is receiver-local workspace continuity sufficient for the Cast MVP, or must the phone
   seed/export a workspace snapshot? Default recommendation: receiver-local workspace is
   sufficient for the first milestone; do not imply cross-device continuity.
2. Should Android live in this repository or a separate one? Defer until the Android
   milestone; decide based on build/release ownership, not this ADR.
3. What are the production HTTPS receiver URL, configured shell origin, and registered Cast
   application ID? Must be supplied by deployment configuration before end-to-end
   validation.
4. Which Apple TV, wired display, and Cast hardware are available for validation? Record
   exact models/OS versions in test results.
5. When both are supported, should AirPlay default to extended desktop or mirroring?
   Preserve current resolver behavior until product requirements and hardware tests support
   a change.
6. What reconnect grace period is appropriate for Cast? Measure receiver lifecycle behavior
   first; use a bounded configurable value and document that process/receiver restarts can
   still lose the session.

---

<!-- source: docs/adr/002-gesture-libraries-and-typescript.md -->

# ADR-002: Replace custom gesture/input stack and migrate DesktopShell to TypeScript

- **Status:** Accepted — TypeScript bridge migration in progress; web window-manager choice superseded by ADR-007
- **Date:** 2026-10-29
- **Scope:** iOS/iPadOS trackpad input, WKWebView desktop pointer/window interaction, DesktopShell build tooling
- **Supersedes:** None
- **Related:** ADR-001, ADR-003, ADR-007, ADR-015, ADR-019, `docs/backlog/desktop-shell-typescript.md`
- **Effective note:** The `interact.js` web window-manager decision is superseded by ADR-007. Native trackpad and TypeScript decisions remain in force.
- **Review 2026-11-03:** Rechecked against workspace independence and local-first operation. The input and build decisions remain valid; the shell must call the application/runtime interfaces in ADR-017/019 rather than infer workspace or runtime state from DOM or window objects.

## Decision

Adopt **Option 2 — Hybrid**: Apple `UIGestureRecognizer`/`UIScrollView` for the iPad trackpad, and `interact.js` behind a narrow adapter for web window drag/resize/snapping. Migrate DesktopShell to TypeScript with `esbuild` and `tsc --noEmit`.

ADR-007 (Proposed) would supersede the web window-manager choice below: WinBox for window mechanics with an AirDesk-owned chrome. The native trackpad and TypeScript decisions remain.

No code changes are approved by this ADR yet. The P0 stabilization items below must ship first, and the existing custom input path stays in place until the library adapter is validated on device.

Previous alternatives considered:

1. **Native-first:** Apple `UIGestureRecognizer`/`UIScrollView` for the iPad trackpad, and keep a small, typed, DOM pointer controller in the web shell.
2. **Hybrid (selected):** native-first trackpad + `interact.js` behind an adapter for window drag/resize/snapping in the web shell.
3. **Web-gesture:** native-first trackpad + `@use-gesture/vanilla` for web gestures.
4. **Window-manager replacement:** adopt `WinBox.js` or similar for desktop windows.
5. **No new runtime library:** native-first + TypeScript-only rewrite of the current custom logic.

## Context

The current input path has accumulated custom gesture, pointer, snapping, drag, keyboard, and routing logic across Swift and JavaScript. The latest change set introduced unacceptable regressions on device:

- Touch-and-hold freezes the app and then crashes it.
- Tapping a desktop icon moves the cursor to the top-left (`0,0`/`1,1`) and the click does not activate the icon.

These are release-blocking regardless of which library is chosen. The regression surface includes:

- `MacTrackpadUIView` custom `touchesBegan/Moved/Ended` state machine.
- New latching `dragMode` path.
- `snapCursor` running DOM queries and geometry reads on every pointer move.
- `moveCursor`/`clickAt` coordinate handling between native `PointerState`, `InputDispatcher`, `bridge.js`, and `desktop.js`.

The JS shell is also difficult to reason about:

- `desktop.js` is 1,586 lines in a single IIFE.
- `apps.js` is 759 lines, `wanix-shell.js` 355 lines, `bridge.js` 200 lines.
- No module boundaries, no types, no unit-test harness, no linting, no bundler.
- Native and web contracts are implicit string messages, so regressions cross language boundaries silently.

## Decision drivers

1. Device reliability and crash-free touch handling.
2. Predictable click coordinates and drag lifecycle.
3. Small dependency surface; no CDN/runtime downloads inside WKWebView.
4. Maintained, licensed (MIT/Apache-2.0), TypeScript-friendly dependencies.
5. Testability in simulator and on device.
6. Ability to keep the existing desktop visual design and Wanix integration.
7. Incremental migration without a flag-day rewrite.

## Research snapshot (2026-10-29)

### Web drag/resize candidates

| Candidate | Fit | Maintenance signal | Notes |
|---|---|---|---|
| `interact.js` | High | ~12.9k stars; maintenance-only, no release in 24 months, last push ~88 days | Drag, resize, multi-touch, inertia, snapping/restrict modifiers; no DOM movement by default; TypeScript types. Best functional fit, but release cadence is a risk. |
| `@use-gesture/vanilla` | Medium | ~9.6k stars; no human commit in ~910 days; latest 10.3.1 | Good pointer gesture abstraction, but vanilla package is much less used than React; no release cadence. |
| `Draggabilly` | Low/medium | ~3.9k stars; last push 2022 | Drag only; no resize/snapping; Safari 14+. Too narrow. |
| `WinBox.js` | Medium/high only if replacing windows | ~6.5k stars; Apache-2.0 | Full HTML5 window manager. Replacing the shell would be a larger product/UI migration than an input fix. |
| `dockview` | Low for this use | ~3.5k stars; active | Docking/tab layout manager, not floating desktop windows. |
| `Golden Layout` | Low for this use | ~6.7k stars; older architecture | Layout/docking, not macOS-style floating windows. |

### Native iOS gesture candidates

| Candidate | Fit | Notes |
|---|---|---|
| Apple `UIGestureRecognizer` subclasses + `UIScrollView`/`UIPanGestureRecognizer` | High | No dependency; Apple-supported; explicit state, cancellation, simultaneous-recognition delegates, velocity, multi-touch counts. Recommended for the trackpad. |
| `UIKitGesturesForSwiftUI` | Low | New (1.0.0), ~14 stars, iOS 18+/Swift 6, small adoption. Not appropriate for a reliability fix. |
| `TransformGesture` / `Gestures` | Low | Niche SwiftUI conveniences; do not solve the native trackpad state machine or WKWebView bridge contract. |

### TypeScript/bundling

- `TypeScript` + `esbuild` is the lowest-friction path for a WKWebView: `platform: "browser"`, `format: "iife"`, single-file outputs, source maps, fast builds.
- `tsc --noEmit` remains the type checker because esbuild does not type-check.
- Recommended output policy: commit built JS into `AirDesk/Resources/DesktopShell/` and verify in CI that `src` and committed output match. This keeps Xcode builds independent of a local Node install.
- Tests: `vitest` for pure TS modules (input state, coordinate mapping, snapping, window drag math) and the existing `WKWebView` integration harness for bridge/DOM behavior.

## Options

### Option 1 — Native-first, no new web runtime library

- Trackpad: replace custom touch state machine with `UITapGestureRecognizer`, `UIPanGestureRecognizer` (one finger), `UIPanGestureRecognizer`/`UIScrollView` (two finger), `UILongPressGestureRecognizer` + pan (drag), and explicit `gestureRecognizer(_:shouldRecognizeSimultaneouslyWith:)`.
- Web shell: keep a typed pointer/drag controller; remove global snap-on-every-move and replace with target-local CSS/geometry snapping.
- Pros: smallest dependency surface; Apple-supported gestures; easiest to reason about cancellation and crashes.
- Cons: we still own window drag/resize/snapping math; no third-party test coverage for DOM interactions.

### Option 2 — Hybrid: native-first trackpad + `interact.js` in the web shell (recommended)

- Trackpad as Option 1.
- Use `interact.js` only for `.window` drag/resize and optional snapping/restriction modifiers.
- Keep AirDesk's cursor model and input routing; `interact.js` receives synthetic pointer events only through a dedicated adapter.
- Pros: mature DOM drag/resize behavior; snapping/restrict modifiers; TypeScript types; isolates risky math.
- Cons: maintenance-only upstream; synthetic pointer events into `interact.js` must be validated in WKWebView; larger bundle than custom code.

### Option 3 — Native-first + `@use-gesture/vanilla`

- Pros: clean gesture state API; MIT; TypeScript.
- Cons: stale releases; vanilla package adoption much lower than React; still needs an adapter for the WKWebView input bridge.

### Option 4 — Replace window management with `WinBox.js`

- Pros: battle-tested floating windows, drag/resize/minimize, no custom window chrome math.
- Cons: changes visual DOM and accessibility structure; conflicts with existing Wanix terminal/app embedding and tests; largest migration risk. Not recommended for an input regression fix.

### Option 5 — TypeScript rewrite only, no new runtime library

- Pros: no dependency or license risk; directly addresses maintainability.
- Cons: does not by itself fix gesture reliability; we keep owning the bug-prone state machine.

## Recommendation

Adopt **Option 2 (hybrid)** as selected. Implementation order:

1. Replace the custom trackpad touch state machine with Apple gesture recognizers first.
2. Remove global `snapCursor` from `moveCursor`; snap only at interaction end or within target-local hit regions.
3. Fix the click coordinate contract before adding any library:
   - every `pointerClick`/`pointerDown`/`pointerMove`/`pointerUp` must carry the same normalized cursor position;
   - `clickAt` must not clamp a missing coordinate to `0`;
   - add a regression test that clicks a desktop icon and asserts the activated target.
4. Migrate DesktopShell to TypeScript behind the existing message contract before replacing internal gesture logic.

`interact.js` is preferred over `@use-gesture/vanilla` for this specific use because it directly covers drag, resize, snapping, and restrictions, and it has a larger, longer-lived adoption base, despite its maintenance-only status.

### Committed artifact integrity

The repository commits both TypeScript sources under `web/src/` and compiled bundles under `AirDesk/Resources/DesktopShell/`. Without a gate, the two drift silently.

- The desktop-shell CI workflow MUST run `node web/scripts/build.mjs` and then `git diff --exit-code AirDesk/Resources/DesktopShell/`. A non-empty diff fails the build.
- The same gate covers bundled WASM (`terminal-core.wasm`, `wanix.wasm`, `rc.wasm`): rebuild from the pinned toolchain and compare checksums before release.
- The five remaining JavaScript runtime files (`apps.js`, `desktop.js`, `wanix-live.js`, `wanix-shell.js`, `wanix-file-worker-fix.js`) migrate into `web/src/desktop/` and `web/src/wanix/`; `docs/backlog/desktop-shell-typescript.md` is retired when the migration completes.
- A generated bundle is never hand-edited; fixes land in TypeScript and are rebuilt.

## Immediate stabilization backlog (P0, before library work)

These are proposals for a separate fix PR, not part of the library migration.

1. Reproduce touch-and-hold freeze/crash with a device sysdiagnose and Xcode Organizer crash log.
2. Remove or feature-flag the latching `dragMode` path until the crash is understood.
3. Remove `snapCursor` from the per-move path; make snapping opt-in and bounded.
4. Audit `moveCursor`/`clickAt` coordinate defaults; never allow absent coordinates to become `0,0`.
5. Verify `pointerClick` carries `currentPoint` after any pending move flush.
6. Add UI regression: tap desktop icon -> cursor stays on icon and icon activates.
7. Add UI regression: press-and-hold trackpad -> no freeze, no crash, drag ends cleanly.

## Consequences

- Native gestures reduce the code we own for touch recognition.
- A web drag library adds a dependency and an adapter, but removes fragile window math.
- TypeScript plus a committed bundle adds CI surface but makes the shell testable and reviewable.
- The existing visual design can be preserved; this is not a shell rewrite.

## Decision log

- 2026-10-29: Proposed; research snapshot recorded.
- 2026-10-29: Accepted Option 2 (native trackpad gestures + `interact.js` web adapter). Implementation deferred until P0 stabilization and TypeScript toolchain land.
- 2026-10-29: Phase 1 toolchain and typed `bridge.js` landed; native gestures and `interact.js` adapter remain.

## References

- `interact.js`: https://interactjs.io/ and https://github.com/taye/interact.js
- `@use-gesture`: https://use-gesture.netlify.app/ and https://github.com/pmndrs/use-gesture
- `Draggabilly`: https://github.com/desandro/draggabilly
- `WinBox.js`: https://github.com/nextapps-de/winbox
- `dockview`: https://github.com/dockview/dockview
- Apple `UIGestureRecognizer`: https://developer.apple.com/documentation/uikit/uigesturerecognizer
- `esbuild`: https://esbuild.github.io/
- TypeScript: https://www.typescriptlang.org/

---

<!-- source: docs/adr/003-dependency-admission-and-licensing.md -->

# ADR-003: Third-party dependency admission and commercial licensing policy

- **Status:** Accepted — qualification gates required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-10-29
- **Scope:** All third-party source, binaries, WASM, SDKs, runtime providers, native agents and services used by AirDesk or Wanix
- **Supersedes:** None
- **Related:** ADR-001, ADR-002, ADR-004, ADR-007, ADR-013, ADR-017, ADR-018, ADR-019
- **Implementation:** Web dependency pins, license gate, and CycloneDX SBOM generation are active as of 2026-10-29.
- **Review 2026-11-03:** Reconciled with the revised provider/agent/application model. This policy is not superseded; new providers and agents must pass the same gates.

## Decision

Adopt a gated dependency policy. A library enters the production baseline only after its license, maintenance, platform fit, security posture, and AirDesk-specific behavior have been reviewed. “Popular” or “upstream-tested” is not sufficient by itself.

Every dependency is assigned one status:

- **Spike:** isolated experiment; not shipped.
- **Trial:** shipped behind an adapter or feature flag; may be removed.
- **Adopt:** approved for production use at a pinned version.
- **Hold:** evaluated but not approved; may be revisited.
- **Reject:** not permitted without a superseding ADR.

Promotion requires the evidence below. A Trial may not become Adopt because it “works on my machine.”

### Scope under the revised architecture

The policy applies independently to:

- native device agents and platform adapters;
- runtime providers, including Wanix, native and browser providers;
- transport, identity and persistence dependencies;
- application packaging and remote-application adapters;
- protocol code generation and SDKs.

Adding a provider or agent does not inherit approval from another platform. Each shipped dependency and binary artifact is admitted or excepted explicitly. Runtime providers must also declare their license and distribution terms in the manifest.

## License policy

### Pre-approved for distributed client code

The following SPDX licenses are approved for code distributed in AirDesk clients, subject to notice and attribution obligations:

- MIT
- BSD-2-Clause
- BSD-3-Clause
- Apache-2.0
- ISC
- MPL-2.0

MPL-2.0 remains file-level copyleft; modified MPL files must be made available under MPL-2.0. Apache-2.0 requires preservation of notices and patent terms.

### GPL

GPL is permitted only in **server-side or separately distributed optional modules** that are not linked, bundled, or shipped inside the AirDesk iOS/Android client or App Store binary. Use a process, container, or network boundary. Commercial use is allowed, but distribution triggers source, notice, and installation obligations.

Where a project offers “GPLv2 or later,” prefer GPLv2 to reduce installation-information obligations. GPL components must not be treated as an implementation detail hidden behind a permissive wrapper.

### AGPL and SSPL

AGPL and SSPL are **case-by-case**. They are not pre-approved. AGPL server use requires a source-offer and network-use review. SSPL requires explicit commercial and legal review because it is not an OSI-approved license and may impose service-distribution obligations.

### LGPL and all other licenses

LGPL is not pre-approved. It requires case-by-case review covering linking, relinking, replacement, and distribution mechanics. All licenses not listed above require review before use.

### Commercial distribution obligations

Before any commercial release:

- produce a complete dependency inventory and SBOM;
- preserve license texts and NOTICE files;
- document source-offer obligations for copyleft components;
- verify that build outputs are reproducible enough to satisfy source obligations;
- obtain legal sign-off for GPL/AGPL/SSPL or any non-pre-approved license;
- confirm that App Store or Play Store terms do not conflict with the license.

## Admission gates

A dependency is eligible for **Adopt** only when all gates pass.

1. **License:** SPDX identifier confirmed, obligations understood, and distribution boundary approved.
2. **Maintenance:** recent release or active commit history, a security-reporting path, and a credible maintainer/bus factor assessment.
3. **Platform fit:** supported in WKWebView, Android WebView, and Cast Chromium where applicable; no undocumented JIT, native-code, or origin assumptions.
4. **Upstream evidence:** upstream test suite passes at the pinned version; known issues are reviewed.
5. **AirDesk evidence:** integration test, failure-mode test, performance benchmark, binary-size measurement, and rollback plan.
6. **Supply chain:** exact version or commit pin, integrity hash, lockfile entry, and provenance note.
7. **Exit strategy:** an adapter boundary or migration plan exists for components that touch runtime, transport, compositor, or terminal behavior.

## Required artifacts

Each adopted dependency must have:

- exact version or commit;
- SPDX license and NOTICE status;
- SBOM entry, preferably CycloneDX;
- lockfile or integrity hash;
- owner and review date;
- link to the qualification benchmark and tests;
- known limitations and removal plan where relevant.

For runtime, terminal and WASM artifacts the SBOM entry additionally records:

- SHA-256 digest of the shipped binary, not only the package integrity hash;
- upstream git commit or pseudo-version;
- build toolchain and version (for example Zig 0.15.2 for `terminal-core.wasm`, pinned Go/TinyGo for `wanix.wasm` and `rc.wasm`);
- build flags and the reproducibility recipe;
- the CI check that rebuilds the artifact and rejects a byte-for-byte mismatch.

`web/scripts/generate-sbom.mjs` and `web/dependency-policy.json` carry these fields so a shipped binary can be traced to source and compiler.

## Exceptions

An exception must be time-boxed and recorded in the adopting ADR or backlog item. It must name:

- the component and version;
- the unmet gate;
- the compensating control;
- the owner;
- the expiry date or next review trigger.

Expired exceptions block release.

### Current recorded exceptions

| Component | Unmet gate | Compensating control | Owner | Review trigger |
| --- | --- | --- | --- | --- |
| Wanix `0.4.0-rc2` rc shell resize patch | Uses a carried patch rather than unmodified upstream | Pinned hashes, source under `third_party/wanix/`, no network load, native rc tests | Engineering lead | Next Wanix upgrade or upstream winch support |
| `'unsafe-eval'` in desktop CSP | Wanix constructs functions dynamically | Local assets only, no remote origins, exact runtime hashes, no broad `'unsafe-inline'` | Security owner | Wanix removes dynamic function construction |

## Consequences

- Adoption is slower and requires evidence, but license contamination and platform surprises are caught before release.
- GPL server components remain possible, including in a commercial product, without putting copyleft code into the client binary.
- Every layer needs an adapter or explicit exit plan, which increases design work but limits lock-in.
- The policy creates ongoing maintenance: SBOM generation, pin updates, security review, and periodic re-qualification.
- “Tested” means tested by upstream and qualified by AirDesk; neither alone is sufficient.

---

<!-- source: docs/adr/004-runtime-and-execution-baseline.md -->

# ADR-004: Runtime providers and execution baseline

- **Status:** Accepted — packaging, provider and performance gates required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-10-29
- **Updated:** 2026-11-03 — Wanix re-scoped as preferred provider; native and browser providers first-class
- **Updated:** 2026-11-03 — research update: Wanix task drivers and 9P namespaces, WASI 0.2 worlds, WASIX demoted, threading profiles
- **Updated:** 2026-11-03 — peer review: execution-tier routing policy and mandatory COOP/COEP isolation headers
- **Updated:** 2026-11-03 — peer review round 3: just-bash removed from production tiers; per-session tier selection; Release 1 WASI split; synchronous WASI fails closed
- **Scope:** Runtime provider model, Wanix packaging, WASI targets, task drivers, 9P namespaces, threading profiles, mobile/web FFI, runtime assets, Puter disposition
- **Amends:** ADR-001 runtime implementation choice only; workspace, display and protocol authority comes from ADR-016/017
- **Supersedes:** None
- **Related:** ADR-001, ADR-003, ADR-006, ADR-007, ADR-009, ADR-014, ADR-017, ADR-018, ADR-019

## Decision

AirDesk uses a provider-neutral runtime model. Wanix is the preferred portable runtime provider, not the only runtime.

- Native platform execution is a first-class provider.
- Browser execution is a first-class provider for web applications and browser presentation.
- Wanix executes portable WASI workloads and can host multiple task drivers in its unified namespace where the platform supports them.
- Wanix may import or export namespaces over 9P/WebSocket. A remote namespace is an execution/resource mechanism, not workspace authority.
- Host functionality reaches Wanix through the capability host ABI, layered on Wanix's file-service boundary rather than an unrestricted host bridge.
- No device is required to install or run Wanix.
- A runtime provider binds to a workspace; it does not own workspace identity, persistence or orchestration.

The provider contract, registry and placement policy are defined by ADR-017.

### Wanix execution baseline

- Wanix executes inside the web runtime on iOS, and later inside Android WebView and a Cast receiver. It does not run as an in-process native Go runtime in the baseline.
- Wanix is a Plan 9-inspired namespace and task system, not only a WASI wrapper. Its task drivers include Go/TinyGo (`gojs`), WASI Wasm, JavaScript workers and v86 x86 Linux. Only qualified drivers ship on a given platform.
- Release 1 has two concrete WASI targets, not one: the Wanix driver runs **`wasip1`** modules, and the native agent runs **`wasi-cli@0.2`** Component Model worlds. A manifest may declare both targets; each provider executes only the world it is qualified for.
- WASI 0.2 Component Model worlds are the native provider's portable baseline: `wasi-cli@0.2`, `wasi-http@0.2`, `wasi-filesystem@0.2` and `wasi-sockets@0.2`. `wasip1` modules are the Wanix baseline. Preview 1 modules may be adapted where a toolchain or task driver requires them.
- Wanix's documented `wasi` task driver targets `wasip1`. WASI 0.2 on Wanix is a qualification gate for the selected driver/toolchain, not an assumed property of Wanix; until it passes, a `wasi-cli@0.2` target is placed on the native provider or reported unsupported.
- Application manifests reference a world and version, not just "WASI". A runtime provider must reject unsupported worlds with a typed capability error.
- WASI 0.3 is stable as of June 2026 and supported by Wasmtime 46+ and jco, but it is not the baseline until Wanix's execution path and the selected toolchain pass qualification. Do not claim 0.3 support from manifest metadata alone.
- WASIX is a Wasmer-specific extension, not the standards baseline. Support it only for a named workload that cannot be built against WASI 0.2/0.3 and only after dependency admission.
- `wazero`, WAMR, Wasmtime and v86 are implementation choices, not architecture. Adopt one only for a named workload and a measured gap in the selected Wanix task driver.
- Threaded WebAssembly requires `SharedArrayBuffer` and cross-origin isolation. The default browser profile is single-threaded; threaded execution is an opt-in profile with a single-threaded fallback.
- Remote namespace import over 9P/WebSocket is a candidate transport for Release 4. It must not bypass capability leases or workspace authority.
- Rust shared cores use UniFFI for Swift/Kotlin bindings. Gomobile is limited to Go/Wanix boundaries where no Rust boundary is appropriate.
- All runtime and terminal assets are bundled locally. No production path depends on a runtime CDN.
- Puter is removed entirely. It is not a production runtime, fallback, reference implementation, demo fixture or bundled asset.

ADRs 001 and 017 define the boundary: `DesktopRuntime` remains the local Wanix adapter, RuntimeRegistry selects providers, and Wanix is one provider among native and browser execution.

### Wanix namespace and host boundary

- Wanix exposes processes, terminals, VMs, browser services and storage as files in a composable namespace.
- OPFS provides browser-persistent storage; it remains subject to eviction and is not the canonical workspace store.
- Remote namespace import uses 9P over WebSocket. Whether a remote namespace is a runtime provider, resource provider or both is an orchestration decision.
- Wanix's host-exported devices and `#web` services provide the existing file-service boundary. The capability host ABI must map onto that boundary with scoped leases, not add an unrestricted host syscall surface.
- A namespace import grants only the files or capabilities exposed by that namespace. It does not grant workspace ownership, device trust or capabilities outside the mounted namespace.

### Execution tier routing

AirDesk has two **production** execution tiers with different isolation and latency properties. The provider and the shell choose a tier explicitly per terminal session; a session must not silently fall back from one tier to another and individual commands do not choose a tier.

| Tier | Engine | Isolation | Use when |
| --- | --- | --- | --- |
| Portable runtime | Wanix task drivers (`gojs`, WASI, JavaScript workers, v86) | Web Worker per task, WASI/Wasm or x86 sandbox, Plan 9 namespace | Stateful WASI/Go/Zig binaries and workloads that need a namespaced filesystem |
| Remote host | `SSHPTYSession` / native agent | Remote POSIX process isolation | Workloads that must run on a remote host or access host-only tooling |

The just-bash TypeScript AST interpreter is an **offline/demo shell only**. It is not a production execution tier, is not admitted as a runtime dependency under ADR-003, and is not offered on any authenticated or remote path. It has no `AsyncLocalStorage` dependency; the demo shell relies on parser depth/token limits and a process-level timeout only. Treating it as a security boundary or as a fallback for a failed portable runtime is prohibited.

- Tier selection is recorded with the terminal session (not per command) so diagnostics explain where the session ran.
- A workload that requires filesystem persistence, native syscalls or an unsupported world fails closed with a typed capability error; it must not be retried in a different tier without a new user-visible session decision.
- Switching tiers requires closing the session and opening a new one; the two tiers never share a process namespace.

### Cross-origin isolation and SharedArrayBuffer

Threaded WebAssembly and synchronous WASI pipes require `SharedArrayBuffer`, which WebKit gates behind cross-origin isolation. The following are mandatory, not advisory:

- `LocalAssetServer` and any Cast/browser receiver host MUST send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` on every HTML, JavaScript and WASM response.
- `LocalAssetServerTests` MUST assert that `window.crossOriginIsolated === true` inside the served WKWebView before the threaded profile is selectable.
- When `SharedArrayBuffer` is unavailable, only asynchronous file-worker RPCs may degrade to `MessagePort` transferables (ArrayBuffer ownership transfer). Synchronous WASI entry points, `wasi-threads`, blocking `fd_read`/`fd_write` and any workload that requires shared memory MUST fail closed with a typed `SynchronizationUnavailable` error. They must not be emulated on the main thread.
- Cast receivers and restricted browser endpoints that cannot satisfy isolation MUST use the single-threaded profile and may run only workloads that do not require `SharedArrayBuffer`; they must not throw `DataCloneError` by posting a `SharedArrayBuffer` across a non-isolated context.
- The single-threaded profile is a real capability reduction, not a transparent fallback: it is chosen per session with a visible diagnostic, and a session that needs shared memory refuses to start rather than degrading silently.

## Runtime provider responsibilities

A provider is responsible for:

- creating, starting, suspending, stopping and destroying runtime instances;
- reporting lifecycle and observed status;
- executing workloads within its declared capability envelope;
- reporting failures with typed errors;
- enforcing runtime-level isolation and resource limits.

A provider is not responsible for:

- workspace identity or desired state;
- device identity, discovery or pairing;
- capability authorization;
- workspace persistence or synchronization;
- controller arbitration;
- display discovery or transport selection;
- orchestration or placement policy.

## Wanix packaging

Wanix and any selected engine or task driver must be reproducible and auditable:

- pin the Wanix module to an exact commit or pseudo-version;
- vendor Go modules with `go mod vendor`;
- build `wanix.wasm` and companion JavaScript in a controlled container or pinned toolchain;
- record the Go version, build flags, source commit, and output checksums;
- include the build recipe and SBOM entry under ADR-003;
- replace any CDN-loaded runtime artifact with the locally built bundle;
- verify offline startup and integrity before execution.

Updates require a new pin, checksum, SBOM diff and runtime regression run. A floating `@latest` or unversioned CDN URL is not permitted.

## Execution engines and task drivers

The runtime provider owns engine choice. AirDesk does not mandate a single Wasm engine.

- **Wanix task drivers:** `gojs`, WASI and JavaScript workers are the initial portable drivers; v86 is an optional legacy x86 driver. A driver is qualified per platform and per workload.
- **Release 1 split:** Wanix executes `wasip1`; the native agent executes `wasi-cli@0.2`. A manifest that declares only `wasi-cli@0.2` is not placed on Wanix until Wanix 0.2 support qualifies; a manifest that declares only `wasip1` is not placed on a native agent that has dropped Preview 1.
- **WASI 0.2:** native baseline target for new portable applications. If a provider cannot execute a required component world, it reports the target unsupported rather than silently downgrading to `wasip1`.
- **WASI 0.3:** evaluation target. Wasmtime 46+ and jco support it; the native agent may target `wasi-cli@0.3` after qualification (with `wasi:io` replaced by `stream<T>`/`future<T>`), but Release 1 ships `0.2`.
- **WASIX:** vendor extension, not a baseline. Admit only for a named Wasmer workload.
- **WAMR / Wasmtime / wazero:** qualification candidates where a named workload exposes a gap. Wasmtime is the likely path for Component Model worlds that the browser Wanix driver cannot run.
- **v86:** only for a legacy x86 workload that cannot be rebuilt or emulated more narrowly. It is a task driver, not a second workspace or display authority.

Adopting an additional engine or driver requires a bundle-size measurement, startup benchmark, fidelity tests and failure-mode tests. “Available” is not a product requirement.

## FFI strategy

UniFFI is the primary cross-language binding layer for Rust transport, serialization and future RDP cores. Gomobile remains limited to Go/Wanix boundaries where it is the natural fit.

High-frequency pointer and terminal events must not cross FFI one call at a time. The boundary accepts batched or framed updates and leaves per-event processing on one side. FFI calls must have measured latency and allocation budgets before Trial promotion.

## Asset delivery

The app and Cast receiver bundle:

- the pinned Wanix WASM/JS runtime;
- the shell and generated TypeScript bundles;
- wterm and its selected core; demo-only just-bash assets are development dependencies and are not part of the production bundle;
- required fonts, workers and WASI modules;
- checksums or integrity metadata used by the loader.

The runtime must not fetch executable code from a CDN in production. Network use is limited to session transport and explicitly configured remote runtimes. Offline startup must be tested after a cold install with networking disabled.

## Puter disposition

Puter is removed.

- Delete the Puter adapter, bundled assets and demo fixtures.
- Do not link Puter into any runtime path.
- Do not treat Puter as a fallback when Wanix fails.
- Do not cite Puter behavior as a compatibility requirement.
- Any UI pattern already adopted is documented in AirDesk design material, not carried as Puter code.

Wanix parity is measured against product requirements, not Puter behavior.

## Acceptance gates

- Native execution works on a supported platform without Wanix installed.
- A browser provider can execute a supported web application without owning workspace state.
- Pinned, vendored Wanix builds reproduce the committed WASM checksum.
- Cold start, compile time, memory and OPFS persistence meet the agreed Wanix budget.
- Application manifests resolve a declared WASI world and version; unsupported worlds fail closed with typed errors.
- Release 1 places `wasip1` workloads on Wanix and `wasi-cli@0.2` workloads on the native agent; a manifest with no qualified target for a provider fails closed.
- WASI Preview 1 adaptation, WASI 0.2 worlds and any claimed WASI 0.3 support are tested separately; none is inferred from another.
- WASIX is absent unless admitted for a named workload.
- The default single-threaded browser profile starts without `SharedArrayBuffer`; the threaded profile requires `crossOriginIsolated` and falls back explicitly.
- `LocalAssetServer` responses carry `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`; `LocalAssetServerTests` asserts `window.crossOriginIsolated === true`.
- Async file-worker RPCs fall back to `MessagePort` transferables and never post a `SharedArrayBuffer` outside an isolated context; synchronous WASI and `wasi-threads` fail closed with `SynchronizationUnavailable`.
- A terminal session is routed to Wanix or a remote host by an explicit per-session policy; an unsupported tier fails closed rather than silently downgrading. just-bash is never a production target.
- A 9P namespace import or export is scoped to its mount and cannot bypass capability leases or workspace authority.
- Offline startup succeeds with no executable CDN dependency.
- Runtime state transitions are provider-defined and exposed through the ADR-017 contract.
- The runtime reports capabilities truthfully; absence is handled without UI or transport branching.
- No Wanix or runtime implementation source is fetched at runtime, and SBOM entries match the shipped artifacts.
- No Puter code, assets or adapter remain in the shipped product.
- Provider failure leaves workspace desired state intact.

## Consequences

- The runtime layer has multiple implementations but one provider contract.
- Wanix is treated as a namespace/task runtime, not a WASI-only sandbox, so its 9P and task-driver capabilities can serve later releases without redefining the provider contract.
- Native platform functionality remains available without Wanix.
- Wanix packaging and SBOM maintenance add release work.
- Reproducible WASM builds and offline startup remain hard requirements for Wanix.
- Demand-driven engines keep the support matrix small but delay optional workloads until a real use case exists.
- WASI 0.2 worlds improve portability, but the Wanix driver and toolchain may not support every world on every platform.
- Keeping a single-threaded profile is less performant but avoids making `SharedArrayBuffer` availability a startup requirement.
- 9P namespace import gives a concrete remote-runtime mechanism but adds authorization, latency and failure-mode work.
- Removing Puter reduces runtime surface and eliminates a competing implementation.
- Bundling all assets increases app/Cast size but removes CDN availability, integrity and offline risks.

---

<!-- source: docs/adr/005-display-and-transport.md -->

# ADR-005: Display profiles, transport, and wire framing

- **Status:** Accepted — hardware and latency qualification required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-10-29
- **Updated:** 2026-11-03 — display endpoints separated from workspace authority
- **Updated:** 2026-11-03 — peer review: Cast message pacing and payload fragmentation limits
- **Scope:** USB-C/AirPlay external displays, Cast receiver, browser and TV endpoints, controller mode, transport, binary framing, latency targets
- **Amends:** ADR-001 display sequencing and transport details; Cast remains receiver-hosted but not workspace-authoritative
- **Supersedes:** None
- **Amended by:** ADR-013 (transport planes), ADR-014 (browser endpoint), ADR-016 (workspace authority), ADR-017 (orchestration)
- **Related:** ADR-001, ADR-003, ADR-004, ADR-008, ADR-010, ADR-013, ADR-014, ADR-016, ADR-017

## Decision

Adopt four explicit display modes and prioritize the native external-display path first.

1. **Mode A — Independent external desktop:** the phone runs the controller while the external display presents the desktop. USB-C is the primary target; AirPlay is supported only where the OS and display path actually permit an independent scene.
2. **Mode B — Mirrored presentation:** used when the OS or display route only supports mirroring. The UI must say so and must not imply an independent desktop.
3. **Mode C — Cast desktop:** the receiver hosts an approved runtime provider and presents the workspace. Cast custom messaging is tried first; authenticated LAN `wss` is the fallback. The receiver is not the workspace authority.
4. **Mode D — Controller/disconnected:** setup, diagnostics, and recovery when no display path is active.

USB-C/AirPlay is the first native milestone. A browser endpoint follows the personal device fabric, not the first workspace release. Cast remains receiver-hosted and supported, but follows the native external-display path rather than defining the MVP sequence.

The modes are presentation outcomes, not a second profile model:

| ADR-005 mode | ADR-001 profile | Note |
| --- | --- | --- |
| Mode A | iOS extended | Independent external scene |
| Mode B | iOS mirrored | Mirrored scene only |
| Mode C | Cast | Receiver hosts a runtime provider; workspace remains independent |
| Mode D | None / preview or disconnected | Controller, setup or recovery |

`ProfileResolver` remains the authority for the profile axes; the mode resolver reports the local presentation outcome.

### Display sessions do not own the workspace

- A workspace may have zero, one or many display sessions.
- A display session stores presentation state, focus and controller attachment.
- Window layout preferences may be persisted by the workspace; transient display state is session-scoped.
- A display reconnect must not recreate or overwrite the workspace.
- A browser, TV or Cast endpoint cannot become the canonical workspace owner.
- Closing a display session does not stop unrelated runtimes or delete application definitions.

## Display rules

- External display presentation uses a `UIWindowScene`, not global `UIScreen` assumptions.
- The phone scene owns the controller UI; the external scene owns the desktop surface where independent mode is supported.
- The coordinator must verify the resolved mode at runtime and report it truthfully.
- On disconnect, cancel active drags, clear pressed modifiers, stop cursor motion, and move to Mode D or the selected fallback.
- A Cast session must not also start a local runtime on the phone.
- A mirrored session must not claim independent-window capability.
- AirPlay independent-display support is a qualification item, not an assumption.

## Transport baseline

Adopt **WebSocket + WebRTC data channel** as the transport baseline.

- **WebSocket** carries control, capability negotiation, fallback input, remote sessions, and WebRTC signaling.
- **WebRTC data channel** is used for direct LAN input when ICE succeeds. It is not used inside the Cast receiver because the Cast Chromium sandbox is reported to block local ICE host candidates.
- **Cast custom messaging** is the primary Cast input path. It is text-only and uses a compact JSON profile with pointer coalescing.
- **Cast pacing and fragmentation:** Cast messages are bounded to the receiver's documented payload size and rate. Larger payloads are fragmented with sequence and reassembly metadata; a slow or stalled receiver causes production to pause, not to drop input or grow an unbounded queue.
- **QUIC** is deferred until a measured need justifies another transport.
- All transports share one logical message model and session/generation/sequence rules; transport choice must not change input semantics.

### WebRTC channels

Use two data channels when WebRTC is active:

- `control`: reliable and ordered, for lifecycle and control messages.
- `input`: unreliable and unordered, with retransmits disabled, for pointer deltas and other latency-sensitive input.

Control messages must not be sent on the unreliable channel. Input frames must be safe to drop or reorder according to sequence rules.

## Wire format

Adopt a hybrid framing model:

- **Pointer input:** a packed, fixed-layout binary frame with a versioned envelope, session/generation identifiers, sequence number, event type, flags, timestamp, and pointer payload.
- **Control/window metadata:** FlatBuffers with a versioned schema.
- **Cast:** a compact JSON profile using the same logical fields; binary framing is not forced through a text-only Cast channel.
- **WebSocket and WebRTC:** binary frames for production input; JSON only for diagnostics or Cast compatibility.
- **rkyv:** not used as a cross-language wire format. It may remain an internal Rust optimization only.

ADR-008 owns the canonical event list and semantic validation. ADR-005 owns the transport envelope and frame encoding.

## Latency target

- **LAN, including Cast when it meets the budget:** 50 ms p95 from controller input timestamp to applied pointer position.
- **Remote sessions:** 100 ms p95.
- Local gesture processing and dispatch targets are defined with the input protocol in ADR-008.

Instrumentation must record the controller timestamp and the display-side application time. Averages are not sufficient; qualification uses p95 and p99 over a defined scenario.

## Security

- A LAN WebSocket fallback must use `wss://` with a trusted certificate and a short-lived 256-bit session token. Plain `ws://` is prohibited.
- Pinned self-signed certificates are not the baseline. A trusted-certificate provisioning strategy is required before the wss fallback can be promoted.
- WebRTC signaling runs over the authenticated WebSocket. DTLS protects the data channel; token and origin checks still apply.
- Cast custom messages must validate session, generation, origin, message size, and token freshness.
- iOS local-network permission and Cast receiver origin restrictions must be handled explicitly.
- No transport may load executable code from a remote origin.

## Acceptance gates

- USB-C and AirPlay scene attach/detach passes on hardware, with truthful independent-versus-mirrored reporting.
- External-display input coordinates and disconnect cleanup pass the existing P0 regressions.
- Cast hardware confirms whether custom messaging meets 50 ms p95; otherwise the authenticated wss fallback is used.
- The Cast receiver never starts a second local runtime.
- Cast payloads stay within the receiver's size and rate limits; oversized payloads fragment and reassemble, and a stalled receiver pauses production without dropping input.
- WebRTC direct LAN succeeds where ICE is available and falls back cleanly to WebSocket when it is not.
- WebRTC is not attempted inside the Cast receiver.
- Packed pointer frames and FlatBuffers control messages round-trip across Swift, TypeScript, and Rust, with malformed-frame rejection.
- No plaintext `ws://` path exists, and the trusted-certificate strategy is documented.
- p95/p99 measurements are recorded for USB-C, AirPlay, Cast, WebRTC LAN, wss LAN, and remote WebSocket.

## Consequences

- Native external display becomes the first commercial display milestone; Cast remains supported but is no longer the sequencing anchor.
- WebRTC adds signaling, ICE, and dual-channel complexity, but provides a direct LAN path outside the Cast sandbox.
- The trusted-certificate requirement for LAN wss may force a relay or certificate-provisioning design; the fallback must not silently downgrade to plaintext.
- FlatBuffers adds schema generation and cross-language build steps.
- Cast’s text-only channel requires a separate compact JSON profile, which must be tested for semantic drift against the binary protocol.
- QUIC remains an option without expanding the initial transport matrix.

---

<!-- source: docs/adr/006-remote-windowing.md -->

# ADR-006: Seamless remote windowing and application remoting

- **Status:** Proposed — post-MVP, qualification spikes required
- **Date:** 2026-10-29
- **Updated:** 2026-11-03 — remote windows are presentation/execution adapters
- **Updated:** 2026-11-03 — research update: Xpra session persistence preferred; remote-app protocols negotiated via AD-CAP
- **Updated:** 2026-11-03 — peer review: logical desktop coordinates and preview affine transforms
- **Updated:** 2026-11-03 — peer review round 3: coordinate, preview and layout-portability rules moved to ADR-008/ADR-001
- **Amended:** 2026-11-03 — ADR-006 no longer defines its own coordinate model.
- **Scope:** Windows/Linux/macOS application remoting, remote window integration, decode paths, remote-host security
- **Supersedes:** None
- **Related:** ADR-001, ADR-003, ADR-004, ADR-005, ADR-007, ADR-008, ADR-016, ADR-017, ADR-019

## Decision

Remote windowing is a **post-MVP phase**. It must not block the local Wanix runtime, native external display, transport, WinBox, wterm, or input-protocol work.

When it enters scope:

1. **Windows and RAIL-capable Linux hosts:** use IronRDP RAIL + EGFX for individual application windows.
2. **iOS client:** run the IronRDP core as native Rust through UniFFI.
3. **Cast/browser client:** use `ironrdp-wasm` in the web runtime.
4. **Decode:** VideoToolbox on iOS; WebCodecs in Cast/browser; server-side JPEG/VP8 fallback only if the H.264 path cannot meet the budget.
5. **Linux fallback:** integrate Xpra seamless first because it is operationally simpler. Treat patched `wslg` + FreeRDP as a later spike, not an initial dependency.
6. **macOS:** use a ScreenCaptureKit host with AirDesk’s own per-window metadata and input protocol. Sill is a reference implementation, not an embedded dependency.
7. **Presentation:** remote windows are ordinary `DesktopWindowManager` windows with a remote surface, not a single full-screen remote desktop.
8. **Persistence:** prefer Xpra-style server-side session persistence, where windows and applications survive client disconnect and reconnect. RDP RAIL sessions follow host policy and must report whether an application survived.
9. **Negotiation:** remote-application protocols are advertised and selected through AD-CAP descriptors. The client must not assume RDP, Xpra or a specific remote host capability.

No remote host implementation ships inside the AirDesk client. Remote backends are separate services or host agents.

### Relationship to workspace and runtime providers

- Remote applications are `RuntimeProvider` and presentation adapters under ADR-017/019.
- The remote provider executes; the display session presents; neither owns the workspace.
- Remote placement is explicit. A remote window must not appear merely because a display endpoint is connected.
- A remote host failure marks the application instance `failed` or `unavailable`; the workspace definition remains.
- Remote window geometry and surface state are presentation state, not workspace authority.

## Client architecture

### Windows and RAIL

- IronRDP provides the RDP connection, RAIL window channel, and EGFX surface channel.
- The native Rust core exposes session, window, surface, and input APIs through UniFFI.
- The web client uses `ironrdp-wasm` only in Cast/browser contexts.
- The client maps RAIL `windowId` to an AirDesk window identity and EGFX `surfaceId` to that window’s drawable surface.
- Surface acknowledgment must pace the server encoder without blocking input dispatch.
- RAIL window create, show, move, resize, minimize, maximize, restore, and close must map to the compositor lifecycle.
- The web canvas must release all pressed inputs on blur or focus loss.

### EGFX decode

- iOS uses VideoToolbox for H.264 decode where available.
- Cast/browser uses a Web Worker plus WebCodecs for EGFX decode; decode must not run on the main thread.
- A server-side JPEG/VP8 surface path is a qualification fallback, not the default.
- The decoder path must preserve the `enable_server_pointer` behavior required by the selected IronRDP version.
- Main-thread stalls, dropped frames, and input starvation are release-blocking.

### Linux fallback

Xpra is the first Linux seamless backend:

- Run Xpra server-side only, under the GPLv2+ server-side boundary in ADR-003.
- Use Xpra’s seamless window model to enumerate and control application windows.
- Prefer Xpra’s persistent, reattachable application sessions. Reconnecting presentation must not be treated as relaunching the application.
- Start with the HTML5 client in the web runtime as the integration reference; build a thin AirDesk adapter if native integration is required.
- Do not bundle GPL Xpra code into the iOS client.

Patched `wslg` + FreeRDP remains a later spike:

- Pin the exact Weston/FreeRDP fork and patches, including the WSLg issue #1501 fixes.
- Build reproducibly and record patches in the SBOM.
- Do not promote it until RAIL windows appear reliably and the patch set is either upstreamed or maintained as a documented fork.
- It is server-side only.

### macOS

- A macOS host agent captures individual windows with ScreenCaptureKit.
- AirDesk defines its own window metadata, z-order, geometry, focus, and input messages; RDP is not required for macOS.
- Input injection uses the macOS accessibility APIs with explicit user permission.
- Sill informs the capture/input architecture but is not a runtime dependency.
- The host must handle display sleep, window destruction, secure input fields, and screen-recording permission revocation.

## Display integration

- Remote windows participate in the same focus, z-order, minimize, maximize, and close model as local windows.
- Window identity must be stable across reconnects and generation changes.
- Remote window titles and app identity are untrusted strings and must be bounded and sanitized.
- On disconnect, remote windows are marked disconnected, inputs are released, and stale surfaces are discarded.
- The compositor must distinguish local and remote window ownership for diagnostics.
- A remote full-screen desktop is not a substitute for per-window remoting and must not be presented as seamless mode.

### Coordinate space and preview scaling moved

The canonical coordinate, preview-transform and layout-portability rules live in ADR-008 ("Coordinates and viewport"), with `DisplayProfile` owned by ADR-001. ADR-006 stores remote-window geometry using those rules; it does not define a second coordinate model.

## Security

- Credentials are handled in native Rust or the secure platform store; they are never exposed to the web shell.
- NLA/CredSSP is expected to use an RDCleanPath-style proxy where required, with certificate validation and no silent trust bypass.
- Remote hosts authenticate with short-lived session tokens; tokens are bound to session generation and transport.
- Clipboard, file transfer, audio, and drive redirection are off by default until separately reviewed.
- Remote window metadata is validated like any other untrusted network input.
- A remote disconnect or canvas blur must release all keys and buttons to prevent stuck input.
- Transport security follows ADR-005; no plaintext remote session is permitted.

## Qualification gates

### Windows / IronRDP

- RAIL window creation, mapping, movement, resize, minimize, maximize, close, and z-order pass against a real Windows host.
- EGFX surface mapping and acknowledgment work for multiple simultaneous windows.
- 1080p30 video and normal desktop interaction meet the ADR-005 latency budgets without starving input.
- Native iOS and WASM Cast clients share the same conformance suite where behavior overlaps.
- The selected IronRDP version is pinned and its known issues are recorded.

### Linux / Xpra

- Seamless window enumeration, geometry updates, focus, and close pass against a real Xpra host.
- Disconnect and reattach restore the same remote windows and application state where the host supports persistence.
- GPL server-side distribution boundary and source-offer obligations are documented.
- The HTML5 integration spike proves whether a native adapter is needed.
- The remote-app protocol is selected through an AD-CAP descriptor, not a hard-coded provider branch.

### Linux / wslg

- The pinned fork builds reproducibly.
- RAIL windows appear, map, and receive input.
- The C-level patches are documented and either upstreamed or carried with an owner and review date.

### macOS

- Per-window capture, resize, minimize, focus, and input injection pass with screen-recording and accessibility permissions.
- Secure input fields and permission revocation fail safely.
- Window z-order and app identity remain stable across reconnects.

## Consequences

- Remote windowing stays out of the critical path until the local product is stable.
- Native Rust and WASM clients increase test matrix; shared Rust core and conformance suites limit divergence.
- Xpra first reduces Linux integration risk but introduces a GPL server-only component and a separate seamless model.
- wslg remains high-risk and may never be promoted; that is acceptable.
- macOS requires a separately distributed host agent with OS permissions, not just a client-library integration.
- Remote window security, credential handling, and clipboard policy need dedicated review before any commercial release.

---

<!-- source: docs/adr/007-winbox-and-wterm.md -->

# ADR-007: Adopt WinBox for window mechanics and wterm for terminal emulation

- **Status:** Accepted — WinBox parity and wterm qualification gates required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-10-29
- **Updated:** 2026-11-03 — Shell and terminal boundaries made provider-neutral
- **Updated:** 2026-11-03 — peer review: Ghostty WASM zero-initialization invariant and PTY flow-control contract
- **Updated:** 2026-11-03 — peer review round 3: just-bash confined to offline/demo; PTY ack, timer fallback and stall timeout defined
- **Amended:** 2026-11-03 — no production execution tier is chosen by this ADR; tier selection belongs to ADR-004.
- **Scope:** DesktopShell window management, window chrome integration, terminal emulation, WKWebView/Cast/native parity
- **Supersedes:** ADR-002 decision to use `interact.js` for web window drag/resize/snapping and its rejection of `WinBox.js`. All other ADR-002 decisions remain in force.
- **Related:** ADR-002, ADR-003, ADR-004, ADR-005, ADR-008, ADR-009, ADR-017, ADR-019
- **Effective note:** This ADR is still Proposed because WinBox parity and wterm qualification are incomplete. Splitting the decision, spike evidence and native SSH transport into separate records is deferred until those gates close.

## Context

The current DesktopShell is a custom IIFE window manager in `desktop.js`. It now passes the P0 input-stability work, but it still owns window creation, z-order, focus, drag, resize, minimize, maximize, close, Dock coordination, pointer routing, and terminal lifecycle. That is a large surface to maintain commercially.

The terminal is currently a `wanix-term` custom element backed by an xterm-compatible implementation. The shell depends on both the element contract and xterm-specific DOM/CSS hooks.

The original terminal choice was Ghostty. After reviewing the integration surface, the product direction changed to **wterm** as the primary terminal stack. wterm provides native DOM text selection and accessibility, pluggable cores, and adapters for an offline just-bash shell and WebSocket transports. The built-in core retained only 1,000 scrollback lines, so the production shell now uses `@wterm/ghostty` as the wterm core while keeping the wterm renderer, input model, and adapter. A standalone GhosttyKit terminal is still not the default path.

ADR-002 selected `interact.js` for web drag/resize and rejected WinBox as too large a migration during an input regression fix. That was the correct decision for P0. The product direction has since changed: AirDesk will adopt tested third-party libraries where they reduce owned surface area, even when that requires a controlled compositor migration.

## Decision

Adopt a library-backed compositor and terminal stack, behind AirDesk-owned adapters:

1. **WinBox.js** owns window mechanics: creation, drag, resize, focus, z-order, minimize, maximize, close, and viewport constraints.
2. **AirDesk owns the chrome and shell**: title bars, traffic lights, menubar, Dock, Spotlight, desktop icons, context menus, wallpaper, and input routing remain AirDesk components.
3. **Full replacement, not a hybrid**: the custom window manager is replaced behind a `DesktopWindowManager` adapter after parity tests pass.
4. **wterm owns terminal emulation and rendering** by default in WKWebView and Cast. The DOM renderer (`@wterm/dom`) is the baseline and the production core is `@wterm/ghostty` with a 16 MiB scrollback budget; the built-in `@wterm/core` remains the lightweight preview/fallback core.
5. **wterm sits behind a `TerminalEngine` adapter** implementing the current `wanix-term` contract. Wanix is not forked.
6. **The terminal is a provider-backed application, not Wanix authority.** The `#task/shell/term` PTY is the default terminal provider in the current release. `@wterm/just-bash` remains an offline/local demo adapter only; it is not a fallback runtime for a failed PTY or Wanix session. The shell must use the application/runtime interfaces in ADR-017/019 so another terminal provider can be added without changing workspace or shell semantics.
7. **SSH uses a native transport, not the renderer.** Remote shells run through SwiftNIO SSH in the app process with a pinned OpenSSH host key; no SSH keys or credentials are bundled into or exposed to the web shell. The `airdeskTerminal` bridge carries only PTY input, output, resize, and lifecycle messages. A `wss` transport remains subject to the ADR-005 certificate and relay gates if it is ever added.
8. **`@wterm/ghostty` is the production core.** The built-in core failed the 5,000-line scrollback gate, so Ghostty is shipped locally with an explicit byte budget. The added 598 kB WASM asset is accepted pending the remaining conformance, memory, and Cast gates.
9. **`interact.js` is retained only for non-WinBox drag surfaces**, if any remain. It is no longer the window drag/resize layer.
10. **Thin upstream-first forks are allowed only for WinBox**, and only if AirDesk chrome cannot be preserved through supported extension points. wterm is not forked.

Exact versions must be pinned under ADR-003. The selected candidates are WinBox `0.2.82` (Apache-2.0), wterm `0.5.7` (Apache-2.0), `@wterm/ghostty` `0.5.7` (Apache-2.0) and `just-bash` `3.6.0` (Apache-2.0). All require release, checksum, license, and platform verification before Trial.

`just-bash` is **not a production execution tier**. It is an offline/demo terminal adapter only, is not admitted under ADR-003/ADR-004 as a runtime, and is never offered on an authenticated, remote or workspace-backed path. It is built from development dependencies and must be labeled as an offline sandbox wherever the debug preview exposes it.

## Architecture

### Provider-neutral shell boundary

- The shell presents applications and windows through ADR-019 interfaces.
- The terminal engine is an application/runtime provider detail, not a workspace authority.
- The shell must not read Wanix namespace internals to determine workspace state, application identity or recovery status.
- Wanix-specific hooks stay behind adapters selected by the runtime provider.
- A terminal or window provider failure is reported as observed application state; it does not delete the workspace definition.
- Window geometry is presentation state; workspace layout may persist preferences, but the shell is not the workspace store.

### Window manager

`DesktopWindowManager` is the only code allowed to call WinBox. The adapter exposes AirDesk-level operations:

- open, close, focus, minimize, maximize/restore;
- set bounds, title, icon, and app identity;
- query focus order and z-order;
- apply viewport insets for menubar and Dock;
- notify shell state when geometry, focus, or lifecycle changes;
- convert native normalized pointer coordinates into window-local coordinates;
- cancel drag/resize on display disconnect, rotation, or session teardown.

The shell must not reach into WinBox internals. If WinBox requires DOM ownership that conflicts with AirDesk chrome, the adapter injects AirDesk chrome through supported options or a thin patch. A fork must be pinned, documented, and kept upstream-first.

### Terminal

`TerminalEngine` preserves the existing terminal contract: `write`, `input`, `paste`, `fit`, `focus`, `connect`, scrollback, resize, and the `_term` compatibility shim used by `wanix-live.js`. The adapter owns DOM/CSS translation, key encoding, and reconnect behavior.

The wterm adapter maps terminal input to the Wanix PTY and PTY output back to `WTerm.write`. Remote controller input must go through the adapter's `input` path rather than synthesizing DOM keyboard events into wterm's textarea. WTerm's native textarea remains the accessible local input surface and must keep its label, selection, copy/paste, search, and focus behavior.

The just-bash adapter runs against its own virtual filesystem and must be visibly identified as an offline sandbox. It must not masquerade as the Wanix workspace or silently receive writes intended for the live PTY. SSH is a separate authenticated transport; the renderer alone does not provide remote access.

wterm and just-bash assets are bundled locally; no runtime CDN dependency is permitted inside WKWebView, Cast, or offline sessions.

#### Ghostty WASM page zero-initialization

Upstream `@wterm/ghostty` fixed an allocator defect where reused WASM linear-memory pages were not zero-initialized after terminal reset or scrollback reallocation, leaking stale glyphs and attributes across sessions ([vercel-labs/wterm#207](https://github.com/vercel-labs/wterm/issues/207)). The production core is pinned to `@wterm/ghostty` `0.5.7`, the first selected build that contains the fix.

- The production `terminal-core.wasm` must include that fix, pinned to the reviewed `0.5.7` build.
- `wterm-ghostty.test.ts` must reset and reallocate the terminal repeatedly and assert that new pages render blank with default attributes.
- A committed WASM binary is a release artifact. The chosen trust root is **byte-for-byte reproduction**: CI rebuilds it from the pinned Zig 0.15.2 source and fails if the binary differs byte-for-byte. Source review alone is not the gate, because a reviewed source tree can still produce a different binary; a reproducible build makes the committed artifact auditable.

#### PTY flow control

Terminal output must not stall the WebKit main thread or overrun the Cast channel. `TerminalBridge` and `wterm-engine` implement a token-bucket/credit contract:

| Parameter | Value | Rule |
| --- | --- | --- |
| In-flight window | 256 KiB | Unacknowledged bytes per terminal stream |
| Ack unit | `ack_bytes` control frame | Emitted after the terminal core consumes the write into scrollback, not merely after paint. A 16 ms timer fallback emits the ack if `requestAnimationFrame` is starved |
| Pause threshold | 256 KiB unacknowledged | `SSHPTYSession` and Wanix PTY reads pause |
| Resume threshold | 128 KiB unacknowledged | Reads resume with hysteresis |
| Cast pacing | Bounded JSON message size and rate | Fragmented payloads never exceed the receiver's documented limit |

- Output is delivered in bounded chunks; a single read cannot exceed the window.
- Dropping terminal output is not permitted: the producer pauses instead.
- The consumer acknowledges only after the terminal core has consumed the bytes into its scrollback model. Paint is not the acknowledgement point, so a slow renderer cannot cause the producer to overrun unread state.
- A 16 ms timer fallback emits the pending ack when `requestAnimationFrame` is starved (background tab, main-thread contention). If no ack arrives for 2 seconds, the stream enters a stall timeout: the producer pauses, the lease is released, and the PTY is closed or suspended deterministically with a typed diagnostic.
- A stalled or disconnected consumer releases the lease and the PTY is closed or suspended deterministically.

### Dependency evidence

| Package | Version | License | SHA-512 integrity |
| --- | --- | --- | --- |
| `winbox` | `0.2.82` | Apache-2.0 | `sha512-fMHaLnnuhyw1mLvzmCTWMpRKDfXUK/Z08VdbyBqDaITFFAd3Fx2BGDCF6rzGSkWrQgo8fHTFpFICofyM36FTnA==` |
| `@wterm/core` | `0.5.7` | Apache-2.0 | `sha512-Dc12KwlWaCrTLABYNqm2OIxlC8vFsTejcJb8uql9oNucn5hj/YVldNOuBDddtSXJCasLBTPJQxdCnhnGZRYHKg==` |
| `@wterm/dom` | `0.5.7` | Apache-2.0 | `sha512-yqnn43PnPdexno0ZHEC94iYIOBhximQBTVDr3qhRuhO3IQ69TjbFHNf7d5+ooRaXcEmPYz38bDNV7OXG+qzV/A==` |
| `@wterm/just-bash` | `0.5.7` | Apache-2.0 | `sha512-pis8+Lgv9egxgNyLc2y33msRJOb1yyJak2zRaSZCm0mpq15qPT0ftJlUywZOiT7R5MVwA+9AOowscVMu5L4XWw==` |
| `just-bash` | `3.6.0` | Apache-2.0 | `sha512-2COjEgcHdqKXeQSiNfPAHmpwQx4S8wATaIwog83g2t645U5tom6FED4CBBdr3M+0ioX4xZ26eODw3/nD6RQ6xw==` |
| `@wterm/ghostty` | `0.5.7` | Apache-2.0 | `sha512-shvpcqzIaz5QuLoTqZ0miotG9GU6/cWPm/7ntjwylhozDRX+wt7DYwvXQenJJ2WtaSSn+wmoMJYplHXDFLjHIQ==` |

## Migration plan

1. **Qualification spike:** WinBox with AirDesk chrome, native pointer input, safe areas, 1080p Cast, focus/z-order, and the P0 long-press/click regressions.
2. **Adapter build:** implement `DesktopWindowManager` and a parity harness against the current shell.
3. **Window cutover:** swap the custom window manager for the adapter, keep a rollback flag, then delete the replaced `desktop.js` window code.
4. **wterm spike:** implement `TerminalEngine` over the Wanix PTY; run VT conformance, complex-script, scrollback, resize, and reconnect tests. Add a just-bash smoke path only after the PTY path passes.
5. **Terminal cutover:** ship wterm web first, retain the xterm path as a fallback until release metrics pass, then remove it.
6. **Remote SSH transport:** implemented natively with SwiftNIO SSH, a pinned host key, and remote PTY/`window-change`; the default startup command attaches to `tmux new -A -s airdesk`.
7. **Native renderer follow-up:** a native terminal engine is a separate decision. GhosttyKit is not the default follow-up merely because an earlier draft selected Ghostty.

Each cutover is independently reversible until its fallback is removed.

## Qualification spike results — 2026-10-30

### WinBox

- Pinned `winbox@0.2.82` under ADR-003 with npm integrity `sha512-fMHaLnnuhyw1mLvzmCTWMpRKDfXUK/Z08VdbyBqDaITFFAd3Fx2BGDCF6rzGSkWrQgo8fHTFpFICofyM36FTnA==`.
- The upstream ESM source was exercised directly in JSDOM, not a mock. WinBox accepts an AirDesk `template` and preserves all resize handles and `.wb-drag` behavior.
- The custom template keeps AirDesk traffic lights, title icon/title, dialog semantics, and app identity while WinBox owns focus, z-order, minimize, maximize/restore, close, and geometry.
- Added the `WinBoxWindowManager` adapter with focus history, viewport insets, close vetoes, lifecycle callbacks, and client-to-window coordinate conversion.
- Four adapter tests pass against the real upstream implementation, including chrome preservation, focus/z-order, traffic-light routing, close vetoes, and duplicate-id focus behavior.
- A debug-only `-AirDeskWinBoxPreview` route loads a bundled three-window harness through the real `DesktopSurface` and WKWebView preview sheet. The harness uses the shipped `shell.css` and upstream WinBox assets.
- The simulator XCUITest covers focus/z-order, titlebar drag, minimize, maximize/restore, and close. It exposed a traffic-light bug where a second maximize tap did not restore; the adapter now toggles correctly and the regression is covered by both unit and UI tests.
- Added production integration and made WinBox the default. `index.html` loads `window-manager.js` and `window-manager.css`; `?windowManager=legacy` or `airdesk.window-manager=legacy` opts back into the legacy manager.
- The production path keeps `desktop.js` app, Dock, and menu state while delegating window creation, focus, z-order, drag, resize, minimize/maximize, and close to WinBox. Compatibility classes preserve the existing `.window` and `.window-body` app/CSS contracts.
- Native protocol pointer events are converted to synthetic pointer plus mouse-compatibility DOM events for WinBox, whose upstream drag path listens for mouse/touch input. The default production XCUITest now covers native drag; physical device drag and long-press still require verification.
- The debug `-AirDeskWinBoxDesktop` route loads the production `index.html` with an explicit WinBox override. The production XCUITest exercises the default path without an override and covers maximize, restore, close, and native drag.
- Hidden desktop WebViews can report `window.innerWidth` as `2` or `10` before the preview surface is attached. Initial windows use `window.screen` dimensions as a fallback viewport instead of opening at that zero-width layout, and the production resize path refreshes WinBox bounds once the real viewport is visible.
- WinBox can retain a stale internal root width after a hidden or late layout. Maximize now dispatches a viewport refresh, then explicitly reprojects the maximized bounds from the live viewport when WinBox's calculated size is smaller. The UI test polls through WinBox's 300 ms size transition instead of reading the frame immediately after the tap.
- Rotation and inset changes reproject non-maximized window origins back inside the visible area through `clampToViewport()`, covered by the window-manager unit test.
- P4-10 moves visual window placement onto compositor `translate3d` offsets while retaining WinBox's internal geometry mechanics, adds containment/isolation to window bodies, pauses inactive WTerm renderers, and adds deterministic BSP and four-edge ribbon tiling. Full web verification passes 306 tests across 46 files; iOS passes 556 tests with 1 skipped.
- The production adapter bundle is 32.8 kB JS with 8.1 kB CSS. No fork is required.
- Full local verification passes: 43 web tests across 8 files, 99 iOS unit tests, 11 iOS UI tests, 6 Rust tests, and `npm run check`.
- Upstream distribution sizes are 11.0 kB for minified JS and 4.8 kB for CSS; the bundled preview build is 16.0 kB.
- License text and attribution are recorded under `third_party/winbox/`.

Still pending before Trial: WKWebView/Cast 60 FPS measurement at 1080p, safe-area/rotation/external-display checks, physical native pointer and long-press regressions, VoiceOver/accessibility review, visual screenshots, signed-app network-disabled packaging, and the category-D parity harness (the simulator harness now covers the adapter lifecycle path).

### wterm

- Package metadata, licenses, and integrities were verified for wterm `0.5.7` and just-bash `3.6.0`.
- Wanix `0.4.0-rc2` is now vendored instead of loaded from jsDelivr. Runtime JS (`sha256 9c0c9f19806b578faf4f9fb15f63d1d1e4ee275a3f056b1a63df42093d1cd47b`), kernel WASM (`sha256 d84e0502d23fb97a45dedf1fd9501c5b58063d464e385679d49c3bd8611f7b86`), and rc shell WASM (`sha256 d37d17954d57267efa9e812b1b7b659c017a508828dddfcdf7ac5b9b60ad8cca`) live under `DesktopShell/wanix/`, with MIT attribution under `third_party/wanix/`. The production desktop and live-kernel route no longer require network access to start Wanix.
- All four desktop pages now carry a restrictive CSP: local scripts and WASM only, local styles, data/blob images, local/blob workers, and no object/form/base targets. `script-src` includes `'unsafe-eval'` because Wanix's Go runtime constructs functions dynamically. Wanix also injects its Go/TinyGo `wasm_exec` glue as an inline script, so the policy allows the two exact runtime hashes (`sha256-a5qOmWtV4zivHG9TzYCcBDIYXWtamE0rSi+b/aPFeYw=` and `sha256-vWvTHbd5URFC6ZXdJfBcriueY7hIyWP2o0+8ycL5u40=`) instead of `'unsafe-inline'`. The live-kernel bootstrap moved out of an inline script, and no remote origins are allowed.
- The documented architecture provides a DOM renderer with native selection, copy/paste, search, accessibility, OSC 8 links, pluggable cores, and an inlined approximately 26 kB Zig/WASM VT core.
- `@wterm/just-bash` depends on `just-bash ^3.4.2`; the selected peer pin is `3.6.0`.
- `@wterm/core`, `@wterm/dom`, and `@wterm/ghostty` are production dependencies. `@wterm/just-bash` and `just-bash` are development dependencies for the offline debug spike, not the production Wanix shell.
- Added a `TerminalEngine` contract and a `WTermEngine` adapter. The adapter queues output until initialization, maps user input to the transport, forwards applied resize dimensions, and keeps remote input out of synthesized DOM events.
- Three headless tests exercise the real `BashShell`: virtual-file `cat`, `cd`/`pwd`, and the `wterm-ok` self-test marker.
- Twelve headless conformance tests exercise both the real `WasmBridge` and real `GhosttyCore`: wide/CJK/emoji/combining/Devanagari/Arabic clusters, alternate-screen restore, scrollback retention/accounting, bracketed paste, mouse/SGR, focus events, application cursor keys, synchronized output, title OSC, palette and true-color SGR, and resize retention. Core-specific expectations cover palette representation and scrollback discard behavior.
- The built-in core retains 1,000 scrollback lines and reports discarded history. The production path no longer uses it for the Wanix terminal.
- `@wterm/ghostty@0.5.7` is now the production core with a 16 MiB `scrollbackLimit`. A 6,000-line headless test at 80 columns retains at least 5,000 lines with zero discarded, so the 5,000-line gate is met for the production core. The packaged WASM is 597,635 bytes and bundled locally as `terminal-core.wasm`.
- Ghostty runs the same parameterized VT matrix as the built-in core, plus a dedicated 5,000-line scrollback gate at 80 columns.
- A debug-only `-AirDeskWTermPreview` route loads a real `WTerm` with `BashShell` and just-bash in WKWebView. The preview auto-runs `echo wterm-ok` and verifies the rendered output through `readText()`.
- The simulator XCUITest passes the `-AirDeskWTermPreview` route and waits for the rendered self-test marker.
- The debug bundle is 2.1 MB unminified with a 57.4 kB CSS bundle. This is not a production size measurement; the preview includes the full just-bash environment.
- just-bash's browser bundle imports an unused `node:zlib` path. The build aliases it to a local shim; gzip is intentionally unavailable in the offline shell.
- Initializing the preview while its sheet is hidden produced a one-column auto-sized grid. The harness uses an explicit 80x24 grid until the surface is visible. The production adapter must initialize after the surface has a real size or re-fit on visibility.
- wterm is now the default production terminal. It lazily loads a 328.1 kB JS / 10.4 kB CSS bundle plus the 598 kB Ghostty WASM asset, waits for the Wanix task PTY, and opens `${task.term}/data` read/write streams. The explicit `?terminal=wterm` pin still selects it; `?terminal=legacy` or `airdesk.terminal=legacy` retains `wanix-term` as a rollback path.
- The WTerm adapter preserves the desktop's `_term` focus/input/paste compatibility hooks, and `desktop.js` now recognizes both `wanix-term` and `.wterm-term`.
- The production XCUITest exercises the default path without a terminal override and verifies engine selection, Ghostty core selection, live Wanix PTY attachment, and keyboard typing through the native bridge. A separate rollback XCUITest selects `-AirDeskLegacyTerminal`, verifies `wanix-term`, and types through the live PTY. The `-AirDeskWTermDesktop` debug flag remains available to pin wterm explicitly.
- The shell now forwards WTerm resize dimensions through the shared RAMFS file `tmp/airdesk-term-size` as `"<cols> <rows>\n"`. The patched `rc` loads that file at startup and polls it every 200 ms, overriding the exported `COLUMNS` and `LINES` values for subsequent commands. Writing `#task/shell/term/winch` from the task namespace fails with `permission denied`, so the signal filesystem is not used for this bridge. This is not a true PTY ioctl: a running full-screen program sees the new size only when it next reads its environment or is relaunched. Native `rc` tests cover size loading, environment override, and change detection. The iPad XCUITest `testLocalWindowSizeReachesShell` passes by maximizing the floating terminal window; device rotation alone does not resize that window.
- Wanix worker sources imported their bundled client library through a base64 `data:` module. The production CSP blocks `data:` scripts, so the Go-js shell worker failed before `rc` could emit output. The Blob bootstrap now inlines that module into the worker source and leaves the CSP unchanged; live `rc` output, keyboard input, and transcript capture now work without relaxing script policy.
- Terminal text now survives a reload or recovery within the same WKWebView session. Within 1.5 seconds of terminal output, the adapter captures retained history and the active screen with `readText()` into IndexedDB database `airdesk.terminal.v1`, store `transcripts`, key `airdesk.terminal.transcript.v1`, capped at 200,000 characters. Writes are async, failures retry, and whitespace-only captures remove the saved record instead of producing a false replay. On the next mount the adapter awaits the saved transcript and replays it with an explicit marker before starting the new shell. Storing plain text rather than raw control bytes prevents stale alternate-screen, cursor, or mouse modes from being replayed. The Wanix shell process still restarts, and byte-exact PTY reconnect plus live process resumption remain unimplemented.
- The web terminal cutover is complete with `wanix-term` retained as an explicit rollback.
- WKWebView/UI CPU was reduced by backing off zero-length terminal reads, coalescing and throttling probe-only terminal data, skipping probe-mode JS log printing, and replacing unbounded SwiftUI `repeatForever` animations with bounded `TimelineView` updates. Measured AirDesk idle CPU on the iPad fell from roughly 50% to 10–13%.
- The remote SSH terminal is implemented in the native app layer: `SSHPTYSession` connects with a pinned OpenSSH host key, allocates a PTY or exec request, forwards input and resize, and streams output through `RemoteTerminalController` and the `airdeskTerminal` bridge. Output flushes are chunked at 64 KiB to bound bridge messages. Settings store the password in the Keychain and default the startup command to `tmux new -A -s airdesk`; applying settings restarts an open Terminal window so local/remote mode switches immediately. In-process SSH server tests cover PTY shell input, resize, exec, host-key rejection, controller output relay, reconnect after transport loss, and large-output chunking; 116 unit tests pass. `scripts/real-ssh-smoke.sh` also passes a real OpenSSH 9.9p2 PTY/interoperability smoke test on the iOS simulator using a temporary Ed25519 key and a temporary remote tmux session over both loopback and a non-loopback Tailscale address. A separate Linux OpenSSH host over Tailscale also passed the same simulator test with a temporary authorized key and remote tmux session. The remaining hardware qualification gates are still pending, so the status remains **Proposed**.

## Acceptance gates

### WinBox

- 60 FPS drag/resize in WKWebView and Cast at 1080p.
- Native pointer coordinates remain correct; no `0,0` regression.
- Long-press, drag-mode, and pointer-capture behavior remain crash-free.
- Focus, z-order, minimize, maximize, close, and Dock coordination pass parity tests.
- Menubar/Dock insets, rotation, external-display changes, and safe areas are correct.
- AirDesk chrome is preserved without a fork; if forked, the patch is minimal and upstreamable.
- Keyboard focus, accessibility labels, and screen-reader order do not regress.
- Offline/CSP behavior is verified and the WinBox bundle stays within the agreed size budget.

### wterm

- VT conformance suite passes against the current terminal behavior.
- Devanagari, Arabic, CJK, emoji, combining marks, and wide characters render correctly.
- 5,000-line scrollback, alternate screen, mouse reporting, and bracketed paste pass.
- `fit`, resize, and focus preserve terminal state; reconnect replays bounded transcript text but does not resume the live process without byte loss.
- Key encoding matches native input, and remote controller input reaches the PTY without DOM event synthesis.
- The `wanix-term` contract and required `_term` compatibility hooks are preserved through the adapter.
- The live Wanix PTY remains the default shell; just-bash is clearly labeled, optional, and isolated from the Wanix filesystem.
- Remote SSH remains opt-in; the local Wanix shell is the default. Enabling it requires a pinned host key, and native PTY input, resize, reconnect, and host-key rejection tests must pass before release.
- WASM load time, memory, and offline bundle size meet the agreed budget.
- Text selection, copy/paste, find, focus order, and VoiceOver behavior pass in WKWebView.
- No runtime CDN is required for Wanix, wterm, just-bash, fonts, or cores.
- The adopted `@wterm/ghostty` core passes the same conformance matrix and keeps its measured size within the agreed bundle/memory budget.
- Terminal reset and scrollback reallocation render blank pages with default attributes; the zero-initialization regression test fails on the pre-fix WASM and passes on the pinned build.
- PTY output pauses at the 256 KiB in-flight window and resumes with hysteresis; no terminal output is silently dropped, and a stalled consumer cannot block input.

## Consequences

- AirDesk stops owning fragile window geometry and terminal parsing code.
- wterm remains the primary terminal stack; its production core is now Ghostty, while a standalone Ghostty terminal is still not the default path.
- just-bash provides an offline demo and test shell, but it is not a general POSIX environment, a Wanix replacement, or a network client.
- SSH remains a transport product, not a renderer feature; the native transport can ship independently of the web renderer while the local Wanix shell remains the default.
- Two mature libraries enter the production surface, with new pins, upgrades, and qualification work.
- The compositor migration temporarily carries both implementations and a rollback flag.
- WinBox’s DOM ownership may force a thin fork; that fork becomes a maintained asset and must be tracked as a supply-chain item.
- wterm is still pre-1.0; its xterm and Ghostty-core compatibility is not assumed, so the adapter and conformance suite are mandatory.
- ADR-002 remains valid for native trackpad gestures and TypeScript tooling, but its web window-manager decision is replaced once this ADR is accepted.

---

<!-- source: docs/adr/008-input-and-control-protocol.md -->

# ADR-008: Canonical input and control protocol

- **Status:** Accepted — schema generation and contract tests required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-10-29
- **Updated:** 2026-11-03 — Input source, focus owner and controller arbitration added
- **Updated:** 2026-11-03 — peer review: dual-path wire discriminator, FlatBuffers evolution rules and conformance gate
- **Updated:** 2026-11-03 — peer review round 3: movement-only packed frame, reliable edge channel, connection-derived context and latency probe
- **Amended:** 2026-11-03 — channel-first routing and layout portability added; packed frames no longer carry edges or timestamps.
- **Scope:** Input event vocabulary, schema ownership, coordinates, coalescing, click semantics, session/generation/sequence rules, multi-controller arbitration
- **Supersedes:** None
- **Related:** ADR-001, ADR-002, ADR-005, ADR-007, ADR-010, ADR-015, ADR-017
- **Counters:** `docs/architecture/identifiers-and-counters.md`

## Compatibility decision (M0-04)

Negotiate both the legacy v1 JSON envelope and PackedPointerFrame v12. A session uses v12 only when both peers advertise v12, both advertise packed movement version 12, and both support the reliable edge channel; every other session falls back to legacy v1. There is no hard cutover in Release 1. Legacy v1 remains read-only compatibility surface and must not grow new event types. The decision is implemented by `InputProtocolNegotiator`, `InputChannelRouter` and `PackedMovementFrame`.

## Decision

Adopt one canonical input vocabulary shared by native gestures, the Air Cursor controller, hardware keyboards, the web shell, Cast, and future remote sessions.

- Transport carries **11 input event types** plus a separate control-message set.
- Session start/end are control messages, not input events.
- A neutral IDL plus a packed-frame specification is the source of truth. Swift, TypeScript, and Rust bindings are generated from it.
- Pointer coordinates are normalized to `0...1`; viewport dimensions are logical pixels.
- Pointer movement is coalesced at 120 Hz with an 8 ms latest-wins window.
- Taps use `pointerDown` + `pointerUp`; the shell synthesizes one DOM click. `pointerClick` remains reserved for constrained sources and must not be paired with down/up for the same gesture.

## Canonical input events

| Event | Payload | Semantics |
|---|---|---|
| `pointerMove` | `x`, `y` | Normalized cursor movement. Coalescible. |
| `pointerDown` | `x`, `y`, `button`, `clickCount` | Primary press. Ordered and non-coalescible. |
| `pointerUp` | `x`, `y`, `button`, `clickCount` | Primary release. Ordered and non-coalescible. |
| `pointerClick` | `x`, `y`, `button`, `clickCount` | Constrained-source semantic click; not sent with down/up for the same gesture. |
| `pointerCancel` | optional reason | Cancels the active gesture and releases captured state. |
| `scroll` | `dx`, `dy` | Ordered, bounded scroll delta. |
| `keyDown` | `key`, `code`, `modifiers` | Ordered key press; used for shortcuts and navigation. |
| `keyUp` | `key`, `code`, `modifiers` | Ordered key release. |
| `textInput` | `text` | Committed text from the platform keyboard or IME. |
| `focusChanged` | `target` | Bounded focus target identifier. |
| `viewportChanged` | `width`, `height` | Logical display pixels. |

Control messages include session lifecycle, readiness, acknowledgements, appearance, runtime state, and shell actions. ADR-001 owns the session handshake; this ADR owns the input vocabulary.

## Multi-controller input context

Every reliable input event carries an envelope in addition to its event payload. Packed movement frames omit these fields and derive them from the authenticated connection (see "Connection-derived context").

| Field | Purpose |
| --- | --- |
| `sessionId` | Display session receiving the input |
| `generation` | Session epoch; stale generations are rejected |
| `senderDeviceId` | Authenticated controller identity |
| `controllerId` | Session-scoped controller attachment |
| `sequence` | Monotonic per-controller sequence |
| `inputSource` | `pointer`, `keyboard`, `touch`, `stylus`, `hardware` or `ime` |
| `focusOwnerId` | Current keyboard/text focus owner, when applicable |

Rules:

- Pointer events identify their controller and render at that controller's cursor.
- Keyboard, text and focus events are accepted only from the current focus owner.
- A focus handoff includes a new `focusChanged` message with the new owner and releases modifiers on the previous owner.
- Disconnect, focus loss and generation change release pressed keys and buttons.
- Duplicate controller IDs, stale generations and revoked devices are rejected.
- Input source is metadata for arbitration and diagnostics, not a permission grant.

ADR-015 owns cursor, focus and arbitration semantics; this ADR owns the wire fields.

## Schema authority

The protocol source lives in a neutral `protocol/` directory:

- FlatBuffers IDL for control messages and variable-length input metadata.
- A versioned packed-frame specification for high-frequency pointer movement.
- Generated Swift, TypeScript, and Rust types.
- Shared constants for event names, versions, modifier allowlists, and bounds.

No language owns a hand-edited copy of the schema. Generated files are committed or reproducibly generated at build time. Contract tests must fail if any language drifts.

Packed movement frames are used for pointer *movement* on WebSocket and WebRTC data channels. Every input-critical edge (`pointerDown`, `pointerUp`, `pointerClick`, `pointerCancel`, `scroll`, `keyDown`, `keyUp`, `textInput`, `focusChanged`) travels as a FlatBuffers `Envelope` on a reliable, ordered input-critical channel. Cast uses its compact JSON profile over the text-only custom channel. JSON is not the production pointer format elsewhere.

### Packed movement frame and reliable edge events

`PackedPointerFrame` v12 is a **movement-only** frame: it reports the current pointer position, held-button mask and modifier state. It does not carry press, release, click, cancel or scroll edges. Sending an edge as a packed frame is a protocol error.

| Offset | Field | Type | Endianness | Constraint |
| --- | --- | --- | --- | --- |
| 0 | `frame_magic` | `uint8` | — | `0xA5` for PackedPointerFrame v12 |
| 1 | `event_flags` | `uint8` | — | bits 0–1 phase: `0b00` = move, other values rejected; bits 2–4 current held-button mask; bits 5–7 current modifier state |
| 2–3 | `lease_epoch_lo` | `uint16` | little | Low 16 bits of the active input lease epoch (ADR-015); mismatches are dropped |
| 4–7 | `seq` | `uint32` | little | Per-controller monotonic movement sequence; `seq <= last_seq` is dropped |
| 8–11 | `x_norm` | `float32` | IEEE-754 little | Normalized X in `0...1` |
| 12–15 | `y_norm` | `float32` | IEEE-754 little | Normalized Y in `0...1` |

Movement frames are stateless hints: dropping one is allowed, and the next frame restores the full position and held-state. Button and modifier edges are authoritative and are never inferred from a movement frame.

### Channel-first routing and discriminator

Receivers route **by channel class first** (ADR-010, `transport-mapping.md`):

- Channel 1 carries packed movement frames only.
- Control, runtime, resource and reliable input-critical channels carry FlatBuffers envelopes only.

The `0xA5` check is therefore defense-in-depth on channels that deliberately multiplex, not the primary discriminator. When a channel does multiplex, a frame beginning with `0xA5` is a packed movement frame; anything else is parsed as a FlatBuffers `Envelope` only after its root offset and `file_identifier` are validated. Unknown discriminators are rejected as a typed protocol error. CI fuzzes the FlatBuffers corpus and fails if any valid envelope's first byte is `0xA5` on a multiplexed channel.

### Connection-derived context

The 16-byte movement frame has no `sessionId`, `generation` or `controllerId`. The receiver MUST derive all three from the authenticated transport connection the frame arrived on (ADR-011). A frame arriving on a connection belonging to a previous session or generation is discarded at the transport before the input path sees it. This is why the packed frame needs only `lease_epoch_lo` and `seq`: identity and session binding are properties of the encrypted connection, not of the frame. This rule does not hold on any shared or unauthenticated path, and movement frames are not accepted there.

### Packed-format versioning

The packed format is negotiated on Channel 0 during the session handshake (`input_packed_version`). `0xA5` identifies v12 and is sent only after both peers advertise a supported packed version. A future packed format uses a new magic byte and is never sent before negotiation; a receiver that sees an unnegotiated magic rejects it with a typed protocol error rather than guessing. This keeps the fixed 16-byte frame self-identifying without spending bytes on an in-frame version field.

### Input latency measurement

The packed frame carries no timestamp: at 120 Hz a 16-bit millisecond timestamp wraps in 65 s, and adding a 32-bit timestamp would not fit the 16-byte budget. Instead, input latency is measured with a `LatencyProbe` exchange on Channel 0 (control), timestamped at send and echo. Per-frame latency is derived from the most recent probe; diagnostics MUST NOT claim per-frame timestamps that the wire does not carry.

### FlatBuffers schema evolution and conformance

`protocol/airdesk.fbs` declares `file_identifier "ADEN"`. Every payload MUST be validated with `EnvelopeBufferHasIdentifier()` before table field access.

Schema changes MUST obey these invariants:

1. **Explicit IDs:** every field in `Envelope`, `InputEvent` and `ControlMessage` carries a contiguous `(id: n)` attribute. A union member consumes two slots: the hidden `payload_type` discriminant and the `payload` offset occupy consecutive IDs.
2. **Append-only evolution:** fields and union variants are added at the end or pinned with explicit IDs. Existing fields are never removed or reordered.
3. **Stable defaults:** scalar default values never change after release. Obsolete fields are marked `(deprecated)`, not deleted.
4. **Conformance gate:** `protocol/generate.sh` and the desktop-shell CI workflow run `flatc --conform protocol/baseline/airdesk_v1.fbs protocol/airdesk.fbs` on every pull request. A baseline schema is committed once the first release schema is frozen.
5. **Regeneration:** a schema change regenerates Swift, Rust and TypeScript bindings in the same change; CI fails on generated-output drift.

## Coordinates and viewport

- Pointer `x`/`y` are normalized to `0...1` and validated as finite numbers.
- Viewport `width`/`height` are logical pixels and bounded.
- Display-side transforms convert normalized coordinates to viewport pixels exactly once.
- Missing or invalid coordinates are rejected; they must never default to `0,0`.
- Multi-display or mirrored sessions still use the active desktop viewport, not the phone viewport.
- Persisted window geometry is stored in **logical desktop coordinates** derived from the active `DisplayProfile` (ADR-001), never in phone or preview-sheet pixels.
- Opening, dismissing or resizing `DesktopPreviewSheet` or `MirroredDesktopView` applies a pure CSS/Metal affine transform to the composited surface. Preview presentation must not mutate stored bounds, z-order, focus order or remote surface dimensions.
- Pointer normalization uses the same inverse transform as rendering, so a tap lands at the same logical point at any preview scale.

### Layout portability across display profiles

A workspace may be presented on a different `DisplayProfile` (phone preview, Cast 1080p, external display) without rewriting desired state.

- Stored geometry is normalized to the profile it was authored on, then scaled by the ratio of logical desktop dimensions. Scale factors are clamped to a documented range so a large desktop does not produce unusably small windows on a phone preview.
- Scaled windows are clamped to the visible desktop bounds; a window is never persisted fully off-screen.
- Minimum and maximum window sizes are profile constraints, applied after scaling and recorded as presentation state, not desired state.
- Focus order and z-order are profile-independent: scaling or reflowing must not reorder them.
- If a window cannot be represented without violating a constraint, it is placed in a deterministic fallback position and flagged `relocated` in the recovery/report output rather than silently dropped.
- Layout changes made solely to fit a preview profile are session-local presentation state and are not committed to the manifest.

## Coalescing and ordering

- Pointer moves are coalesced to a 120 Hz cadence with an 8 ms latest-wins window; they are the only traffic allowed on the unreliable packed movement path.
- `pointerDown`, `pointerUp`, `pointerClick`, `pointerCancel`, `scroll`, `keyDown`, `keyUp`, `textInput` and `focusChanged` travel on the reliable input-critical channel and are never coalesced or reordered.
- A drop of a stale pointer move is allowed; a drop of a click, key, or text event is not silently ignored without a recovery rule.
- Sequence numbers are monotonic per session. Generation changes invalidate older frames.
- The receiver rejects stale session/generation frames and ignores duplicate sequence numbers according to ADR-001’s at-most-once rules.
- Acknowledgements are diagnostic/flow-control signals, not permission to replay clicks or keys.

## Click semantics

The normative pointer path is `pointerDown` then `pointerUp`, carrying `clickCount`. The desktop shell synthesizes a single DOM click on release when the gesture qualifies.

`pointerClick` is reserved for sources that cannot supply a reliable down/up pair, such as a constrained Cast sender, an accessibility action, or a test fixture. A source must never send both a `pointerClick` and a down/up pair for the same activation. The receiver must de-duplicate within the gesture window if a malformed or buggy source violates this rule.

This preserves the 11-event vocabulary without creating two activation paths for normal pointer input.

## Validation

The shared validator enforces:

- supported protocol version;
- bounded session identifier and non-negative generation;
- monotonic sequence number;
- finite timestamp;
- normalized coordinates;
- button range `0...4`, click count `1...3`;
- modifier allowlist;
- bounded scroll deltas, key/code lengths, text length, focus target, and viewport dimensions;
- required fields per event type, with malformed frames rejected before dispatch.

Validation errors are diagnostic. They must not crash the shell or trigger a retry storm.

## Acceptance gates

- All 11 events round-trip through Swift, TypeScript, and Rust generated bindings.
- Packed movement frames and FlatBuffers control messages decode identically across languages.
- Channel-first routing sends every edge event on the reliable channel; the `0xA5` check rejects unnegotiated or misplaced packed frames without trial deserialization.
- No valid FlatBuffers envelope in the CI fuzz corpus begins with `0xA5` on a multiplexed channel.
- `flatc --conform` against the frozen baseline schema passes in CI, and generated bindings show zero diff after regeneration.
- Fuzz tests reject malformed, oversized, stale-generation, and duplicate-sequence frames, and reject a packed frame carrying an edge phase.
- A movement frame can be dropped with no lost button, key or scroll edge.
- Latency is measured by the Channel 0 probe; diagnostics do not report per-frame timestamps.
- Coalescing preserves down/up ordering and keeps click/key/text delivery intact.
- One tap produces exactly one activation, whether delivered by down/up or by a constrained-source click.
- Cursor coordinates remain correct after viewport resize, rotation, and external-display changes; no `0,0` regression.
- The 50 ms p95 LAN and 100 ms p95 remote transport budgets from ADR-005 are measured with the canonical schema.
- Reconnect does not replay clicks or keys and does not accept stale-generation input.
- Two controllers can move independent cursors without stealing each other's pointer.
- Keyboard and text events from a non-focus controller are rejected.
- Focus handoff and disconnect release modifiers and pressed buttons on the previous owner.

## Consequences

- One schema and generated bindings replace implicit string contracts and reduce cross-language drift.
- Code generation adds a build step and must be reproducible under ADR-003.
- Packed movement frames improve bandwidth and decode cost, but require a versioned binary specification and fuzzing. Edges cost a FlatBuffers envelope, which is the correct trade for ordering and reliability.
- Restricting `pointerClick` to constrained sources avoids double activation but requires source-specific adapters.
- Cast’s JSON profile remains a separate encoding, so semantic parity tests are mandatory.
- The current `InputEvent` enum and validation code will need migration, but their bounds and failure cases are a useful baseline.

---

<!-- source: docs/adr/009-workspace-persistence-and-recovery.md -->

# ADR-009: Workspace persistence, desired state and recovery

- **Status:** Accepted — implementation and recovery gates required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-03
- **Updated:** 2026-11-03 — major amendment for workspace desired/observed state and independent recovery domains
- **Updated:** 2026-11-03 — research update: per-field merge metadata recorded now; CRDTs confined to Release 5 shared documents
- **Updated:** 2026-11-03 — peer review: monotonic checkpoint sequencing and two-phase browser/native reconciliation
- **Updated:** 2026-11-03 — peer review round 3: native commits independently; `webcontent_checkpoint_seq`; terminal transcript references replace "terminal head"
- **Amended by:** ADR-020 (workspace host role and authority handoff)
- **Deciders:** Product owner, engineering lead
- **Scope:** Workspace manifest, desired/observed state, merge metadata, local storage, resource references, recovery checkpoints, migration, layout persistence
- **Supersedes:** None
- **Amends:** ADR-001, ADR-005, ADR-016
- **Related:** ADR-004, ADR-011, ADR-013, ADR-014, ADR-015, ADR-016, ADR-017, ADR-019
- **Counters:** `docs/architecture/identifiers-and-counters.md`

## Context

The current `Workspace` is a runtime label plus an identifier. `SessionCoordinator` resets to `.default` during session setup, and `SessionRecovery` is retry backoff rather than durable state restoration. Window state is owned by the desktop shell and WinBox adapter.

That is a product problem, not only an implementation gap. A workspace that loses its layout, preferences and application state on disconnect is a demonstration rather than a dependable workspace.

The revised blueprint makes the workspace the persistent logical environment and separates desired state from observed state. This ADR defines persistence and recovery for that model.

Storage domains have different guarantees and must not be treated as one:

- native workspace and application storage;
- Wanix and browser OPFS/IndexedDB storage;
- Cast receiver storage;
- remote terminal sessions;
- native SSH and Keychain credentials.

## Decision

### 1. Workspace persists independently of runtime and display

Introduce a versioned `WorkspaceManifest` owned by AirDesk, not by Wanix, WinBox, WebKit, a Cast receiver or a browser endpoint. A runtime binds to a workspace; it does not define it.

The manifest contains:

| Field | Purpose |
| --- | --- |
| `id` | Stable workspace identity, independent of device, runtime and session |
| `schemaVersion` | Manifest schema version |
| `revision` | Monotonic local revision |
| `owner` | Local personal identity reference; not a device identity |
| `metadata` | Name, timestamps, last active device |
| `layout` | Logical display preferences, window records and focus order |
| `applications` | Application definitions |
| `instances` | Desired instance state, placement and configuration |
| `executionBindings` | Preferred provider, placement and fallback policy |
| `resources` | Resource references and access policy |
| `preferences` | Workspace-scoped user preferences |
| `mergeMetadata` | Per-field `lww`, `append-log` or `manual` classification for future sync |
| `recovery` | Last checkpoint ID, journal sequence and integrity hash |

The manifest must not contain credentials, private keys, raw terminal output, clipboard contents or arbitrary remote URIs.

### 2. Desired state and observed state are separate

The manifest is desired state. Observed state is produced by orchestration and runtime providers and is never merged into the manifest.

```text
ApplicationInstanceDefinition
  id, applicationId
  desiredState: running | stopped | suspended
  placement
  configuration
```

```text
ApplicationInstanceStatus
  instanceId
  observedState: starting | running | suspended | stopped | failed | unavailable
  runtimeProviderId, runtimeInstanceId, deviceId
  lastHeartbeat, lastError
```

- A disconnected device makes observed state `unavailable`; it does not remove the definition.
- A runtime failure reports `failed`; it does not rewrite desired state.
- Reconciling desired state is an orchestrator action, not a persistence mutation.

### 3. Resources are references

The manifest references resources rather than assuming one storage location:

```text
ResourceReference
  id
  kind: file | document | database | application-data | runtime-volume
  providerId
  resourceId
  accessPolicy
  persistence
```

- Resource identity is stable across devices and providers.
- Resource access policy is separate from runtime placement.
- Local, remote and later synchronized storage use the same reference model.
- A missing provider makes a resource unavailable; it does not silently rewrite the reference.

### 3.1 Merge class metadata is recorded now

Every synchronizable field carries metadata that states how a future sync layer may combine it:

| Merge class | Use |
| --- | --- |
| `lww` | Scalar preference or metadata where the latest accepted revision wins |
| `append-log` | Activity, history or event records that append rather than replace |
| `manual` | Identity, ownership, security, placement or structure that requires explicit user or orchestrator resolution |

```text
FieldMetadata
  path
  merge: lww | append-log | manual
  sinceSchemaVersion
```

Rules:

- V1 still rejects concurrent local writers; merge metadata does not enable merging.
- The workspace manifest, application definitions, resource ownership and security fields default to `manual`.
- Layout bounds and focus can be `lww`; history and audit records can be `append-log`.
- Unknown fields are treated as `manual` until classified.
- A field without merge metadata must not be synchronized automatically.
- CRDTs remain confined to Release 5 shared documents; they are not the workspace merge strategy.

### 4. Define a backend-neutral `WorkspaceStore`

The store contract supports:

- load latest committed manifest;
- commit an atomic revision;
- append a recovery journal entry;
- read a checkpoint;
- validate schema and integrity;
- migrate older schema versions;
- report durability honestly.

The v1 native reference uses an atomic file-backed manifest and append-only journal under Application Support. SQLite may replace the backend without changing the manifest contract if journal size, querying or transactional requirements justify it. A new database dependency requires ADR-003 admission.

### 5. Durability has a concrete definition

For the native store, a commit is durable only after:

1. the complete new revision is written;
2. the file is synchronized with `fsync` or `F_FULLFSYNC` where available;
3. an atomic rename publishes the revision;
4. the store records the commit result.

The implementation records the iOS file-protection class. Writes may fail when the device is locked; the UI must report that state rather than claiming success. Browser OPFS/IndexedDB durability is explicitly weaker and is not included in the native zero-loss gate.

### 5.1 Native commits independently; WebContent is reconcilable

The native store is authoritative and commits without waiting for the WebContent (OPFS/IndexedDB) store. The two stores keep separate counters:

- The native store assigns a monotonic `checkpoint_seq: uint64` for each durable native commit. Sequence values are never reused across relaunch. A native commit is complete when its manifest revision is durable (section 5); it is not delayed by a browser flush.
- The WebContent store assigns `webcontent_checkpoint_seq: uint64` for its own flushes. It is a distinct counter with a distinct owner and is not compared for ordering against the native `checkpoint_seq`.
- On recovery, the native store replays its journal from the last durable native checkpoint. The WebContent store then reconciles from the last `webcontent_checkpoint_seq` it can prove.
- If the WebContent store reports a lower sequence, or cannot report one (OPFS evicted, private mode, first run), the recovery report marks browser presentation state as **degraded** and rebuilds it from native durable state. Native state is never truncated to match a browser store.
- Replay is idempotent: applying the same native journal delta twice produces the same workspace revision. Browser replay is keyed by the WebContent checkpoint and is likewise idempotent.
- `checkpoint_seq`, `webcontent_checkpoint_seq`, the manifest revision and ADR-016 `workspace_seq` are all different counters; see `docs/architecture/identifiers-and-counters.md`.

### 5.2 Terminal state has no "head" counter

A terminal is workspace state, not a stream offset. Persistent terminal state is a `terminal_session_id` plus a reference to a transcript store:

- The native transcript store commits independently under its own journal and `checkpoint_seq`. A terminal session can be recovered by replaying its transcript from a known durable offset.
- The WebContent shell records `webcontent_checkpoint_seq` for the presentation copy only. A lower or missing value marks the terminal view degraded; the transcript is re-fetched from the native store rather than truncated or assumed current.
- Browser and native terminal replay is idempotent and keyed by `(terminal_session_id, durable_offset)`. Applying the same transcript range twice does not duplicate output or input echoes.
- There is no single "terminal head" shared across stores, and no counter implies that a browser copy and the native transcript are at the same position.

### 6. Multiple writers are rejected, not merged

- The native store accepts one writer per workspace revision.
- A commit carries the expected revision.
- A mismatched revision is rejected and the caller must reload.
- Do not use last-writer-wins for workspace desired state, application definitions or resource ownership.
- Merge metadata is declarative for future sync; it does not relax the single-writer rule in v1.
- Multi-device synchronization later introduces explicit conflict policy; it is not simulated by concurrent local writes.
- CRDTs are not used for workspace desired state.
- A display session or runtime provider is never a second workspace writer.

### 7. Recovery domains are independent

Recovery must distinguish:

1. **Workspace recovery** — desired state, layout, preferences and metadata.
2. **Runtime recovery** — a provider restarting or reconnecting an instance.
3. **Display session recovery** — reconnecting or replacing presentation.
4. **Device attachment recovery** — a device or capability becoming available again.

Rules:

- A display reconnect must not recreate or overwrite the workspace.
- A runtime crash must not erase application definitions.
- A device disconnect must not revoke workspace ownership.
- Recovery reports what was restored, restarted, reattached, made unavailable or lost.
- Unresolved state is preserved for later reconciliation.

### 8. Terminal transcripts are a separate, sensitive store

- Terminal transcripts are not stored in the workspace manifest.
- Transcript persistence is opt-in or clearly disclosed.
- Transcripts are encrypted at rest and bounded by retention and size limits.
- Remote SSH output may contain secrets and is treated as sensitive.
- The `no raw terminal output in manifest` rule does not permit plaintext transcript storage elsewhere.
- Transcript replay never implies live process restoration.

### 9. Window layout is logical, not DOM state

Persist:

- Window identity and application instance.
- Bounds, display identity and display state.
- Focus order and active window.
- Surface type and connection health.

Do not persist raw `zIndex`, DOM nodes, WinBox instances or transient pointer state. z-order is reconstructed from focus history. WinBox remains an adapter, not the source of truth.

### 10. Schema evolution is mandatory

- Unknown optional fields are preserved where practical.
- Missing optional fields receive documented defaults.
- A failed migration must preserve the last readable revision.
- A corrupt manifest falls back to the last valid checkpoint and shows a recovery warning.
- Integrity hashes detect corruption; they do not authenticate the manifest.
- Schema versions are independent for workspace, application, capability and resource records.

### 11. Browser and receiver durability are qualified, not assumed

A Cast receiver or browser may report persistent storage while still losing it. `persistentStorage: true` is a capability observation, not a durability guarantee. Cross-device resume requires the later synchronization service and is out of scope for this ADR.

## Consequences

### Positive

- Workspace desired state survives device, runtime and display failure.
- Recovery behavior can be reasoned about per domain.
- Resource references allow local, remote and future synchronized storage.
- Runtime and display components cannot silently become persistence authorities.
- Browser and Cast storage limits are stated honestly.

### Negative

- Requires versioned schemas, migration and a journal.
- Requires reconciliation between desired and observed state.
- Recovery reports and UI states become more detailed.
- Cross-device synchronization remains deferred.

## Acceptance gates

- Workspace survives app termination, relaunch, display disconnect and receiver reload in controlled tests.
- A workspace can be restored without a display session.
- Desired application state is not rewritten by observed runtime failure.
- Corrupt manifest and failed migration fall back to the last valid revision with a user-visible report.
- Committed window layout and focus order restore without DOM or WinBox state.
- Terminal transcript restore is labeled separately from process restoration.
- No credentials or raw terminal output are written to the manifest or journal.
- Transcript persistence, if enabled, is encrypted at rest, bounded and disclosed.
- Browser OPFS eviction is documented as a limitation and does not corrupt native state.
- Committed-state loss is zero for the native store under the defined test matrix; browser and in-flight state are excluded and reported truthfully.
- A WebContent relaunch replays from its last provable `webcontent_checkpoint_seq` and is idempotent; a lower or missing value marks browser state degraded and never truncates native state.
- Native commits do not wait for a browser flush.
- Terminal recovery replays a transcript range keyed by `(terminal_session_id, durable_offset)` without duplicating output.
- Concurrent writers with a stale revision are rejected and cannot overwrite a newer revision.
- Every synchronizable field has `lww`, `append-log` or `manual` metadata; unclassified fields default to `manual` and are not auto-merged.
- Recovery distinguishes workspace, runtime, display and device-attachment outcomes.

## Options considered

| Option | Why not chosen |
| --- | --- |
| Manifest plus append-only journal | Chosen: small, auditable, no database dependency for v1 |
| SQLite from day one | Adds an ADR-003 dependency before journal size or querying justifies it; the backend can be replaced without changing the manifest contract |
| Two-phase commit with the WebContent store | Couples native durability to an evictable browser flush; replaced by independent native commits in §5.1 |
| Full event log or CRDT | Belongs to Release 4 synchronization, not local recovery |

## Out of scope

- Cloud sync and encrypted multi-device replication before Release 4.
- CRDTs or collaborative editing outside Release 5 shared documents.
- Multi-user ownership and permissions before Release 5.
- S3 or arbitrary remote snapshot URIs.
- Live shell process restoration across WebKit termination.

---

<!-- source: docs/adr/010-airdesk-fabric-protocol.md -->

# ADR-010: AirDesk Fabric Protocol semantic scope and module boundaries

- **Status:** Accepted — specification and conformance gates required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-03
- **Updated:** 2026-11-03 — major amendment for orchestration, runtime and resource modules
- **Updated:** 2026-11-03 — peer review round 3: channel 1R for reliable edges; AD-DEV naming; AD-CAP consumer timing
- **Deciders:** Engineering lead, protocol owner
- **Scope:** Protocol semantics, module boundaries, versioning, schema evolution, orchestration and lifecycle messages, Cast projection
- **Supersedes:** None
- **Related:** ADR-001, ADR-004, ADR-005, ADR-008, ADR-009, ADR-011, ADR-012, ADR-013, ADR-014, ADR-015, ADR-016, ADR-017, ADR-018, ADR-019

## Context

AirDesk needs one logical way for devices to participate in a workspace across different transports. It does not need another transport protocol.

The existing repository already has:

- ADR-001 session/runtime/display separation.
- ADR-005 display profiles, transport framing and Cast messaging.
- ADR-008 canonical input vocabulary.
- A FlatBuffers schema and generated Swift, TypeScript and Rust bindings.

The proposed AirDesk Fabric Protocol (ADFP) is useful only if it extends those decisions rather than creating a parallel stack.

## Decision

### 1. ADFP owns semantics, not networking

ADFP defines workspace and device meaning:

- device identity references;
- session establishment and negotiation;
- capability advertisement, grants and invocation;
- workspace identity and recovery references;
- application and window lifecycle semantics when they enter scope.

ADFP does not define TCP, UDP, TLS, WebRTC, QUIC or a new cryptographic transport.

### 1.1 Channel classes

ADFP traffic is partitioned into five logical channel classes. The transport binding maps them to datagrams or streams without changing semantics (see `docs/protocols/transport-mapping.md`).

| Channel | Class | Traffic | Delivery |
| --- | --- | --- | --- |
| 0 | Control and handshake | Version negotiation (including packed-format version), pairing, capability presentation, lease heartbeats, `LatencyProbe` | Reliable bidirectional stream |
| 1 | Pointer-movement hot path | 16-byte `PackedPointerFrame` movement only, monotonic `seq` | Unreliable datagrams; WebSocket fallback is ordered reliable and relies on `seq` discard; stale frames dropped |
| 1R | Reliable input-critical | Input edges: `pointerDown`/`Up`/`Click`/`Cancel`, `scroll`, keyboard, text, focus, as FlatBuffers `Envelope` | Reliable ordered stream |
| 2..N | Runtime and PTY streams | `stdin`, `stdout`, `stderr`, `resize`, `signal` | Reliable bidirectional streams with per-stream byte credit |
| M..K | VFS resource mounts | Plan 9-inspired ADFP `ResourceRpc` ops (`Attach` … `Clunk`), not 9P2000 tags | Reliable bidirectional streams |

Version negotiation follows ADR-008's M0-04 decision: v1 legacy and v12 packed movement coexist during Release 1. Channel 1 is used only after both peers select v12 and advertise packed version 12; older peers use the legacy v1 envelope. Unknown or unnegotiated `0xA5` frames are rejected, never guessed.

Receivers route by channel first: Channel 1 is packed movement only and Channel 1R is FlatBuffers edges only; neither channel is multiplexed. A heavy build on a runtime stream cannot block interactive input on Channel 1/1R or resource mounts on another stream.

### 2. Module set is deliberately scoped

MVP modules:

| Module | Responsibility | Relationship |
| --- | --- | --- |
| AD-DEV | Device identity, discovery, pairing and health | ADR-011 |
| AD-LINK | Session establishment, connectivity and transport negotiation, cancellation | ADR-005, ADR-013 |
| AD-CAP | Capability descriptor, leases and invocation | ADR-012, ADR-018 |
| AD-WS | Workspace identity, desired-state references, reconciliation and recovery | ADR-009, ADR-016, ADR-017 |
| AD-INPUT | Pointer, keyboard, touch, text and controller arbitration | ADR-008, ADR-015 |
| AD-DISPLAY | Display registration, viewport and presentation profile | ADR-005, ADR-014 |
| AD-RUNTIME | Runtime provider lifecycle, execution and observed status | ADR-004, ADR-017 |
| AD-RESOURCE | Resource references, access and transfer | ADR-009, ADR-016 |

Early modules:

- AD-APP: application manifests and lifecycle (ADR-019).
- AD-WINDOW: window metadata and operations.

Later modules:

- AD-MEDIA: camera, microphone, audio and video negotiation.
- AD-SYNC: encrypted synchronization and conflict handling.
- AD-AI: intent and task execution.
- AD-GROUP: multi-user membership and collaboration.

A device may implement AD-INPUT and AD-DISPLAY without implementing AD-APP, AD-RUNTIME or AD-MEDIA. ADFP must not require a device to implement every module.

### 2.1 Orchestration and lifecycle messages

AD-WS and AD-RUNTIME carry semantic messages for:

- workspace open, close, desired-state update and reconciliation;
- application instance desired/observed state;
- runtime create, start, suspend, stop, destroy and status;
- capability lease request, release, expiry and revocation;
- resource reference resolution and access denial;
- placement request and placement result;
- recovery and unavailable-state reporting.

These messages describe intent and observed results. They do not make the coordinator, display endpoint or runtime provider the workspace authority.

### 3. Existing ADRs remain authoritative for their domains

- ADR-005 owns display profiles, transport envelopes and Cast framing.
- ADR-008 owns the input event vocabulary, validation and coalescing.
- ADR-009 owns workspace persistence.
- ADR-013 owns transport sequencing and selection.
- ADR-014 owns browser endpoint topology.
- ADR-015 owns session ownership, cursors and keyboard focus.

AD-CAP is active, not speculative. The first concrete consumers are the Release 2 native/phone files and camera capabilities, which use scoped grants rather than device-wide permissions. Browser applications consume the same model in Release 3; they are not the justification for shipping AD-CAP in Release 2.

`ProfileResolver` (ADR-001) chooses a display/runtime profile. `CapabilityResolver` (ADR-012) chooses a capability provider. They are separate resolvers; AD-CAP supplies the provider facts both consume.

ADFP must not duplicate or contradict those decisions.

### 4. Session ownership is explicit

- AD-LINK is the canonical ADFP session-establishment vocabulary.
- AD-DEV supplies device identity, discovery and pairing.
- ADR-011 supplies session credentials.
- ADR-015 owns cursor, focus and multi-controller arbitration.
- ADR-001's Cast v2 handshake is a transport-specific legacy handshake.
- AD-LINK must state whether it wraps or subsumes Cast v2; it may not introduce a second incompatible session model.

### 5. FlatBuffers remains the canonical control schema

Do not switch to Protocol Buffers or CBOR now. The existing `protocol/airdesk.fbs` is the source of truth.

The current control message is too loosely typed:

- `appearance`, `message`, `action` and `code` are generic strings.
- There is no request correlation, idempotency, expiry, sender identity or cancellation field.

Evolve the schema in a backward-compatible protocol revision:

- Add a control-plane header with `message_id`, `sender_device_id`, `correlation_id`, `idempotency_key`, `expires_at` and `cancellation_id`.
- Add typed payload tables for identity, pairing, capability, session, workspace, window, resource and error messages.
- Keep high-frequency pointer frames compact; do not add the rich header to every pointer move.
- Preserve the compact Cast JSON profile as a projection with semantic parity tests.
- Keep generated bindings committed and reproducible.

Do not change the schema without conformance fixtures and a migration note.

### 6. Version axes are independent

Track separately:

- Wire-format version.
- Capability-interface version.
- Workspace-manifest version.
- Application-manifest version.
- Discovery protocol version.
- Transport binding and transport protocol version, including WebTransport's evolving wire format.

A protocol version match is not sufficient. Peers negotiate supported capabilities and fail closed when a required capability or version is absent. AD-LINK negotiation must distinguish ADFP semantic compatibility from transport compatibility.

### 7. Request semantics are explicit

Control messages support:

- request/response correlation;
- idempotency keys;
- expiration;
- cancellation;
- bounded message sizes;
- sender identity;
- authorization context;
- typed error codes and retry classification.

Pointer movement may be dropped when stale. Clicks, key releases, text commits and lifecycle transitions must not be silently lost.

### 8. Conformance is a release gate

Maintain shared fixtures across Swift, TypeScript and Rust:

- valid round-trips;
- duplicate messages;
- stale session and generation values;
- malformed and oversized frames;
- cancellation;
- keyboard release and focus loss;
- viewport changes;
- Cast JSON semantic parity.

## Consequences

### Positive

- One semantic protocol can span browser, native, Cast and future host agents.
- Existing input and display work is preserved.
- Transport experiments do not require protocol rewrites.
- Capability and workspace behavior can be tested independently of transport.

### Negative

- Typed payloads require a schema migration and generated-binding updates.
- More control-plane metadata increases validation work.
- The Cast JSON projection can drift from the binary schema without parity tests.

## Acceptance gates

- ADFP 0.1 specification describes active modules and explicit non-goals.
- The envelope and typed control payloads round-trip across Swift and TypeScript; Rust round-trip is qualified only when a Rust host is in scope.
- Malformed, oversized, duplicate and stale-generation messages are rejected.
- Cast JSON and FlatBuffers carry equivalent control semantics for supported messages.
- No active module duplicates ADR-005, ADR-008, ADR-014, ADR-015, ADR-016 or ADR-017 ownership.
- A device can participate with a subset of modules.
- AD-LINK, ADR-001, ADR-011 and ADR-015 use one session vocabulary; the Cast v2 relationship is stated.
- AD-WS and AD-RUNTIME can express workspace desired state, placement and observed runtime status without transferring workspace authority.
- AD-CAP can express a scoped lease, expiry and revocation.
- AD-RESOURCE can resolve a resource reference and report access denial without embedding a provider-local path.
- Lifecycle messages are idempotent and correlated.

## Options considered

| Option | Why not chosen |
| --- | --- |
| One monolithic protocol module | Couples identity, capability, workspace and input policy; the scoped module set keeps ownership explicit |
| JSON-only wire format | Cannot meet the pointer hot path; JSON is kept only for the Cast adapter |
| Reuse 9P, mDNS and HTTP unchanged | None of them expresses capability leases, workspace sequencing or authenticated pairing by itself |
| A custom transport | Loses mature WebSocket, QUIC, WebRTC and WebTransport adapters and their browser support |
| FlatBuffers envelopes plus packed movement frames | Chosen: typed control messages, compact hot path, and generated cross-language bindings |

## Out of scope

- Replacing FlatBuffers with another serialization format.
- Defining a new transport or cryptographic handshake.
- Implementing AD-APP, AD-WINDOW, AD-MEDIA, AD-SYNC, AD-AI or AD-GROUP in this cycle.
- Making libp2p a required dependency.

---

<!-- source: docs/adr/011-device-identity-discovery-pairing.md -->

# ADR-011: Device identity, discovery and secure pairing

- **Status:** Accepted — pairing and platform qualification gates required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-03
- **Updated:** 2026-11-03 — device trust separated from workspace ownership and user identity
- **Updated:** 2026-11-03 — peer review: RFC 9383 SPAKE2+ pairing bound to the TLS 1.3 exporter
- **Updated:** 2026-11-03 — peer review round 3: browser pairing binds the host certificate hash; canonical DNS-SD records and TXT keys
- **Updated:** 2026-11-07 — native SPAKE2+, scrypt registration and the canonical transcript/signature/session flow reproduce the browser fixture; live binding/UI remain pending
- **Deciders:** Security owner, engineering lead
- **Scope:** Device keys, identity lifecycle, local discovery, QR pairing, session authentication, revocation, trust boundaries
- **Supersedes:** None
- **Related:** ADR-001, ADR-005, ADR-009, ADR-010, ADR-012, ADR-013, ADR-014, ADR-015, ADR-016, ADR-018

## Context

The device-fabric release needs a pairing path that works without a central account and without assuming that multicast discovery works on the target network. Native and future browser endpoints need stable identities that survive address changes.

The pairing design must also work with iOS background restrictions and browser permission and secure-context rules.

## Decision

### 1. Device identity is cryptographic and stable

Each AirDesk device generates a persistent key pair.

- Ed25519 is the default application identity algorithm.
- P-256 is the fallback where Ed25519 is unavailable, including browser profiles without Ed25519 WebCrypto support and hardware-backed native keys where required.
- The private key is stored in the Keychain with appropriate access control.
- Secure Enclave does not provide Ed25519 signing keys; a hardware-backed P-256 key or a hardware-backed wrapping key is used rather than claiming Ed25519 Secure Enclave support.
- The public key fingerprint is the device identity anchor.
- The `deviceId` is a random identifier derived from or bound to the public key, not a device name, IP address or user-visible label.
- Device display names are metadata and are not trusted for authorization.
- Keys support rotation, revocation and lost-device recovery.

No account login is required for local pairing in v1. Cloud identity and cross-device account sync are separate future decisions.

### 1.1 Device trust is not workspace ownership

- A paired device is trusted to participate, not to own the workspace.
- Device identity is not a user identity and not a workspace owner identity.
- Pairing does not grant workspace membership, collaboration rights or optional capabilities.
- Workspace ownership belongs to the workspace model in ADR-016.
- A controller attachment is a session role, not workspace ownership.
- Future user identity, workspace membership and roles require a separate decision.
- Revoking a device invalidates its trust and session credentials; it does not delete the workspace.

### 1.2 Future user identity uses WebAuthn/FIDO2, not device keys

When AirDesk adds account or multi-user identity, use WebAuthn/FIDO2 as the user-authentication reference:

- A passkey or platform authenticator proves user identity to a relying party.
- The user handle is opaque and separate from device names, device IDs and public-key fingerprints.
- User verification is requested explicitly; user presence and user verification are not treated as equivalent.
- Synced and device-bound credentials are distinguishable for policy.
- Device identity remains the transport and capability-trust anchor. A user credential does not automatically grant device trust, and device trust does not prove user identity.
- Workspace ownership and membership reference user identity, not a device identity.

Local v1 pairing still requires no account.

### 2. Discovery is layered

| Path | Use | Notes |
| --- | --- | --- |
| QR pairing | Universal fallback and endpoint bootstrap | Required for the device fabric and browser endpoint |
| Bonjour/DNS-SD | Native local discovery | Optional adapter, never required |
| Authenticated rendezvous | Browser or cross-network discovery | Future; must not be required for LAN use |
| Nearby Connections / Wi-Fi Aware | Optional native proximity adapters | Deferred until measured need |

Do not require mDNS for correctness. Browser endpoints use QR or an authenticated rendezvous because browser multicast discovery is restricted.

### 3. DNS-SD advertises minimal information

The canonical service records are:

- `_airdesk._tcp.local.` — control endpoint (TLS WebSocket), advertised whenever mDNS is enabled.
- `_airdesk._udp.local.` — optional WebTransport/QUIC hint, advertised only when a WebTransport listener is running.

Canonical TXT keys:

```text
txtvers=1
adfp_ver=1.0
device_type=host|controller|display
certhash_current=<sha256>
certhash_next=<sha256>
```

`device_type` is coarse. The DNS-SD instance name is a random per-boot label, not a stable device identifier.

Do not advertise:

- a stable device ID (`dev_id`) or role bitmask (`role_mask`);
- authentication tokens;
- private paths;
- capability details;
- user names;
- camera, microphone or filesystem availability;
- anything that enables fingerprinting or capability inference before authentication.

Detailed capabilities and stable identities are exchanged only after authenticated pairing. The `certhash_*` values are certificate hashes, not identities; they are accepted only as described in section 4.2.

### 4. QR pairing is an authenticated bootstrap

A pairing QR code contains only what is needed to begin a session:

- protocol version;
- ephemeral public key;
- random nonce;
- expiry;
- endpoint hint or rendezvous reference;
- optional relay hint.

The QR code must not contain reusable long-term secrets.

Pairing sequence:

1. The receiver displays a short-lived QR code.
2. The controller scans it and verifies the protocol and expiry.
3. Both sides perform an authenticated ephemeral key exchange.
4. Both sides display or compare a short authentication fingerprint where practical.
5. The device is added to the workspace with explicit capability grants.
6. A short-lived session credential is issued.

Pairing transcript:

- The password-authenticated exchange is RFC 9383 SPAKE2+ over P-256 for browser/native interoperability (section 4.1).
- The transcript hash binds `protocol_version`, initiator and responder device IDs, both SPAKE2+ shares and confirmation tags, nonces, expiry, endpoint hints and requested capabilities with SHA-256.
- The transcript binds a channel-binding value: the TLS exporter `EXPORTER-AirDesk-Pairing-v1` when both peers are native and can read it, otherwise the host certificate hash delivered out of band (section 4.2). It is never left unbound.
- Each side signs the transcript with its long-term Ed25519 key, or its P-256 key when that is the device identity.
- The short authentication string is a truncated hash of the completed transcript and is compared out of band where a display is available.
- Session keys are derived from the SPAKE2+ secret, the channel-binding value and the transcript hash; long-term private keys never leave their device.

The flow rejects expired nonces, replayed QR codes, transcript mismatches, invalid signatures and mismatched fingerprints.

The flow is named **AD-PAIR-1**. It is one construction, not a family of loosely specified pairing modes.

### 4.1 PIN and QR pairing use SPAKE2+ (RFC 9383)

AD-PAIR-1 uses RFC 9383 SPAKE2+ for the PIN/QR password-authenticated exchange. SPAKE2+ is augmented: only the host stores the verifier, so a compromised controller cannot impersonate the host without the PIN.

- The password is the short-lived 6-digit PIN or the secret carried in the QR payload. It is never transmitted.
- The group is P-256 for browser/native interoperability; the SPAKE2+ identity fields are `initiator` / `responder` domain-separated with the ADFP protocol version and both device IDs.
- When both peers are native, the exchange is bound to the established TLS 1.3 connection through the keying-material exporter with label `EXPORTER-AirDesk-Pairing-v1` and the pairing transcript as context. A relay that terminates TLS on a different connection cannot complete the exchange.
- The channel-binding value and the SPAKE2+ confirmation keys are mixed into the session-key derivation; the short authentication string is derived from the combined transcript.
- Failed attempts are rate-limited; the PIN expires after a short window and after a bounded number of attempts.
- The transcript, confirmation tags and key schedule are specified with test vectors before implementation.

An active MITM relay that forwards bytes between two TLS connections cannot produce the same exporter value on both legs, so binding the SPAKE2+ transcript to the exporter closes the relay attack that SPAKE2+ alone does not.

### 4.2 Browser endpoints bind to the host certificate hash instead of the exporter

Web browsers do not expose TLS keying-material exporters to JavaScript, and WKWebView does not expose them to the page either. A browser/native pairing therefore cannot use `EXPORTER-AirDesk-Pairing-v1`. The rule is:

- If either peer is a browser (including the WKWebView shell), the host's TLS certificate SHA-256 is carried out of band in the QR payload or the authenticated rendezvous response, and that hash is mixed into the pairing transcript.
- The hash must come from the pairing payload or a signed advertisement. A hash observed from the live connection, from mDNS alone, or from an unsigned redirect is not accepted; accepting it would let a relay substitute its own certificate.
- The browser verifies the server certificate matches the out-of-band hash before the SPAKE2+ exchange (WebTransport `serverCertificateHashes`, WebSocket via the native shell's pinned-certificate policy).
- Native peers continue to bind the exporter and may additionally bind the certificate hash. The transcript records which binding was used so the two sides cannot silently disagree.
- A pairing attempt that presents no acceptable binding is rejected; there is no "unbound" mode.

This closes the same relay attack for browser endpoints while remaining implementable in WebKit.

### 5. Transport security is not reimplemented

Use TLS 1.3 or DTLS as provided by the selected transport. Use application-level device authentication and capability grants to authorize actions.

Do not layer Noise over DTLS merely for defense in depth unless a specific libp2p adapter requires it.

No plaintext LAN fallback is permitted.

### 6. Browser constraints are explicit

- Browser camera, microphone, clipboard and local-network access require user permission.
- Some APIs require HTTPS or a secure context.
- A browser receiver may not be able to scan a QR code; the phone scans the receiver's code.
- A browser cannot be assumed to be an always-on workspace server.
- Browser private keys must be non-extractable where supported and are stored in IndexedDB or OPFS.
- Browser storage may be evicted; eviction loses the browser identity and requires re-pairing.
- The app must surface re-pairing explicitly and must not silently rotate the browser identity.
- A browser identity is scoped to one browser profile on one device; it is not an account identity.

If the browser endpoint cannot satisfy secure-context or hosting requirements, the external-display path remains the fallback MVP.

### 7. iOS background limits are part of the model

AirDesk must not promise persistent peer availability while the iOS app is suspended. Session reconnection follows application lifecycle events. Long-lived workspace availability requires a host, browser endpoint or receiver that is allowed to remain active.

### 8. Revocation and audit are required

- A paired device can be revoked.
- Revocation invalidates session credentials and capability grants.
- Lost-device recovery requires a local confirmation flow, not a display-name lookup.
- Pairing and revocation events are auditable locally.

## Consequences

### Positive

- Pairing does not require an account or a cloud dependency.
- Device identity survives IP and network changes.
- QR provides a cross-platform fallback.
- Capability grants are tied to authenticated devices.

### Negative

- Key storage, rotation and recovery add implementation work.
- QR pairing alone does not provide remote connectivity.
- Bonjour and browser discovery differ significantly.
- Native proximity transports add SDK and lifecycle burden.

## Acceptance gates

- AD-PAIR-1 succeeds between a supported controller and a native agent or browser endpoint with Ed25519 identities, or P-256 where Ed25519 is unavailable.
- AD-PAIR-1 uses RFC 9383 SPAKE2+ over P-256 and binds the transcript to `EXPORTER-AirDesk-Pairing-v1` for native/native pairs; a relay that terminates two different TLS connections cannot complete pairing.
- Browser/native pairing binds the host certificate SHA-256 from the pairing payload or signed advertisement (no browser exporter is assumed); a certificate hash taken only from the live connection or unsigned mDNS is rejected.
- An unbound pairing attempt is rejected; the transcript records which binding was used.
- Expired, replayed or transcript-mismatched QR codes are rejected; failed PIN attempts are rate-limited and the PIN expires.
- A revoked device cannot establish a new session or use existing grants.
- Pairing alone does not grant workspace ownership, membership or optional capabilities.
- Device trust, workspace ownership and controller attachment are represented by separate identifiers.
- DNS-SD records contain no tokens, private paths or capability details.
- Pairing works when mDNS is unavailable.
- No plaintext LAN session path exists.
- iOS suspension behavior is documented and tested.
- Browser permission and secure-context limitations are reported truthfully.
- Browser identity storage eviction produces an explicit re-pair flow and no silent key rotation.
- Pairing transcript construction, signature inputs and session-key derivation are specified and have test vectors.

## Options considered

| Option | Why not chosen |
| --- | --- |
| Account-based identity | Requires a cloud service and breaks offline-first pairing |
| Trust-on-first-use without a PIN or QR secret | Gives no protection against an active MITM |
| Plain SPAKE2+ without a channel binding | A TLS-terminating relay can complete two independent exchanges |
| SPAKE2+ plus TLS exporter or out-of-band certificate hash | Chosen: password-authenticated, offline, and bound to the real channel in both native and browser cases |
| Noise layered over TLS | Adds complexity without a named threat the TLS binding does not cover |

## Out of scope

- Account identity and cloud login in v1.
- WebAuthn/FIDO2 implementation before a user-identity release.
- Cross-network rendezvous and TURN relay.
- Multi-user group membership.
- libp2p as a required identity layer.
- Nearby Connections or Wi-Fi Aware implementation.

---

<!-- source: docs/adr/012-capability-advertisement-and-authorization.md -->

# ADR-012: Capability advertisement, invocation and authorization

- **Status:** Accepted — capability and authorization gates required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-03
- **Updated:** 2026-11-03 — capability leases and application context added
- **Updated:** 2026-11-03 — peer review: compact COSE_Sign1 capability tokens with bounded delegation depth
- **Updated:** 2026-11-03 — peer review round 3: provider/owner root issuance, `jti`, `cnf`, session-`generation` `epoch_id`, `restricted` availability
- **Amended by:** ADR-020 (workspace host role and authority handoff)
- **Deciders:** Security owner, engineering lead
- **Scope:** Capability descriptors, leases, grants, invocation, resolution, audit, revocation, application context
- **Supersedes:** None
- **Related:** ADR-001, ADR-005, ADR-008, ADR-010, ADR-011, ADR-013, ADR-014, ADR-015, ADR-016, ADR-017, ADR-018, ADR-019, ADR-020
- **Counters:** `docs/architecture/identifiers-and-counters.md`

## Context

`RuntimeCapabilities` is a set of booleans that describes a runtime, not a distributed device fabric. It does not express availability, permission requirements, resource limits, transport, expiry or revocation.

AirDesk needs devices to contribute specific capabilities without granting wholesale access to the device.

## Decision

### 1. Capabilities are versioned interfaces

A capability descriptor contains:

| Field | Purpose |
| --- | --- |
| `cap_uri` | Canonical identifier, for example `airdesk://media/camera/capture`. This is the only capability identifier; there is no separate dotted form on the wire |
| `version` | Capability-interface version |
| `providerDeviceId` | Device offering the capability |
| `inputSchema` / `outputSchema` | Typed invocation contract |
| `permissions` | Required user or workspace permissions |
| `execution` | Local, streaming or remote; cancellable and resumable flags |
| `constraints` | Resolution, latency, resource or sandbox limits |
| `transport` | Transport channel used to invoke it |

Capability identifiers are semantic. A device does not need to expose its operating system or implementation.

### 2. Availability and authorization are separate

Do not combine them in one status field.

| Axis | Values |
| --- | --- |
| Availability | `available`, `busy`, `restricted`, `unavailable` |
| Authorization | `ungranted`, `granted`, `denied`, `revoked` |

`restricted` means the capability exists but policy or local state limits its use (for example, camera while the screen is locked, or a quota-limited runtime). It is distinct from `busy` (temporarily occupied) and `unavailable` (not present or not reachable).

A capability can be available but ungranted. It can be granted but currently unavailable. The UI must not imply that availability is permission.

A **grant** is the durable signed policy decision. A **lease** is the short-lived runtime access derived from a grant. Holding one does not imply the other: a grant with no lease authorizes nothing at runtime, and a lease cannot exist without a grant.

### 3. Grants are scoped, short-lived and auditable

A grant contains:

- `cap_uri` and capability version (the `cap_uri` *is* the capability identifier; there is no separate numeric ID on the wire);
- provider device;
- resource scope;
- issuing workspace and user context;
- creation time and expiry;
- grantor;
- audit identifier;
- revocation status.

Do not grant `filesystem.access`. Grant scoped capabilities such as:

- `airdesk://fs/documents/read`;
- `airdesk://fs/documents/write`;
- `airdesk://media/camera/capture`;
- `airdesk://clipboard/read`;
- `airdesk://compute/wasm/execute`.

High-impact capabilities require explicit user approval. Expired, revoked or out-of-scope grants are denied.

### 4. Grant issuance and revocation are explicit

- A **root grant** is issued only by the authenticated user on the provider device, or by the workspace owner key acting for that user. A workspace host, coordinator or requester cannot mint a root grant (ADR-020 §3).
- The issuer signs the grant with a grant-signing key bound to the device identity from ADR-011.
- The verifier is the provider device or the provider's local policy engine.
- The coordinator may distribute revocation records but must not mint grants or leases.
- A grant names its issuer, subject device, provider device, scope, expiry and revocation sequence.
- Revocation records are signed and sequence-numbered.
- A provider that cannot obtain a current-enough revocation record fails closed for high-impact capabilities.
- Offline providers may accept a bounded-staleness revocation window; the window is explicit per capability.
- Revocation invalidates new invocations; an in-flight invocation is cancelled unless the capability declares a safe completion path.

### 4.1 Capability leases are the bounded access object

A **capability lease** is the time-bounded authorization a requester holds for a capability. A signed grant records the policy decision; the lease records the active, scoped access.

A lease contains:

- lease ID;
- device and `cap_uri`;
- workspace ID;
- requesting application ID;
- requester device and session IDs;
- granted operations and resource scope;
- issue time and expiry;
- revocation state;
- usage constraints;
- audit identifier.

Rules:

- A lease is required for every non-public capability invocation.
- The workspace and application context are part of the authorization decision.
- A lease cannot outlive its grant or workspace authorization.
- A lease is scoped to one application instance unless the capability contract explicitly permits sharing.
- A lease may be revoked without revoking unrelated capabilities.
- The provider enforces the lease; the requester cannot self-extend it.
- A lease does not grant workspace ownership or collaboration rights.

### 4.2 Grant tokens are compact COSE_Sign1

Grants and delegated capability chains use CBOR Object Signing and Encryption (`COSE_Sign1`) with Ed25519 signatures. Compact binary tokens are chosen over nested-JWT UCAN because UCAN adds DID resolution and per-hop envelope overhead at runtime; the compact form keeps the verify path small and dependency-free.

Token claims:

| Claim | Meaning |
| --- | --- |
| `iss` | Issuer device or user-authorized grant service (ADR-011 identity) |
| `sub` | Subject device or workload identity |
| `aud` | Provider device or capability resource |
| `jti` | Unique token ID; revocation and replay tracking key |
| `cap_uri` | Attenuated capability URI and the capability identifier, for example `airdesk://fs/workspace/readwrite` or `airdesk://pty/spawn` |
| `op` | Allowed operations within the capability |
| `nbf` | Not-before time |
| `exp` | Expiry time |
| `epoch_id` | Display-session `generation` the grant is valid for (ADR-020). It is **not** `lease_epoch`; leases change far more often |
| `cnf` | Confirmation key: SHA-256 thumbprint of the controller's device or per-session key |
| `parent` | Hash of the parent token for delegation chains |

Rules:

- A root grant is issued by the provider-approved user or workspace owner key; delegation narrows from there.
- A delegated chain has a maximum depth of 3 hops: provider-approved root → workspace orchestrator → runtime task.
- Each hop may only narrow `cap_uri`, operations, resource scope and expiry; it cannot widen them.
- `jti` is unique per token and is recorded so a token can be revoked or denied replay independently of its `parent` chain.
- When `cnf` is present, every invocation must carry a proof-of-possession signature from the named key (or a channel binding that proves it). A token presented without the matching key is rejected even if the signature chain is valid.
- `epoch_id` is the display session's `generation`; a token bound to an old generation is rejected at the provider. See `docs/architecture/identifiers-and-counters.md`.
- Effective validity starts at the latest `nbf` and ends at the earliest `exp` across the chain.
- Verification bounds the chain length and total token size before parsing to prevent denial of service.
- Revocation is checked against the latest signed revocation record; stale records fail closed for high-impact capabilities.
- A token does not grant workspace ownership, device trust or capabilities outside its `cap_uri`.

### 5. Invocation is request/response with cancellation

A capability invocation includes:

- request and correlation IDs;
- workspace ID;
- requesting application and instance IDs;
- provider device and session;
- `cap_uri` and version;
- `jti` of the authorizing grant;
- lease reference;
- typed arguments;
- expiry and cancellation token.

The response includes:

- request ID;
- result or typed error;
- resource reference;
- content hash where applicable;
- execution metadata;
- cancellation status.

Streaming capabilities use explicit open, data, close and cancel messages. Cancellation must not leave resources allocated.

### 6. The resolver chooses providers; the caller asks for capabilities

The caller requests a capability, not a device. A `CapabilityResolver` filters providers by:

- capability version;
- authorization;
- availability;
- constraints;
- latency budget;
- execution location.

Provider selection must be deterministic for tests and explainable in diagnostics.

### 7. Capability interfaces evolve independently

Capability versions are negotiated separately from the transport and wire format. A device may support several versions of a capability. Unsupported required versions fail closed with a typed error.

### 8. Device and workspace permissions are not implicit

Connecting a phone does not grant access to its camera roll, microphone, clipboard or filesystem. Pairing establishes identity; it does not establish capability authorization.

### 9. Browser applications are capability consumers

The browser is a first-class consumer of the same model:

- A browser application requesting files receives a scoped file grant.
- A browser application requesting camera receives a scoped camera grant.
- The browser does not receive device-wide filesystem or media authority.
- A browser application cannot self-approve a grant.
- User approval is mediated by the provider device or an explicit workspace prompt.
- A browser application's origin, identity and session are part of the authorization context.

AD-CAP is active in the MVP, not deferred. The initial consumer set is files and camera.

## Consequences

### Positive

- Devices can contribute narrow capabilities without exposing the whole device.
- Permissions, expiry and revocation become testable.
- The workspace can choose compute, display or input providers without device-specific branching.
- Capability contracts can evolve independently of transport.

### Negative

- Adds schema, resolver and audit implementation work.
- Requires explicit UI for permission prompts and revocation.
- Poorly scoped capabilities can still create privacy risk.
- Capability discovery after pairing adds a second negotiation step.

## Acceptance gates

- Descriptor validation rejects unknown required versions and malformed constraints.
- Unauthorized, expired and revoked grants and leases are denied.
- A lease cannot outlive its grant, application instance or workspace authorization.
- A capability request can be authorized, leased and revoked.
- Application context is part of the authorization decision.
- A granted but busy capability is reported as `busy` (or `restricted` where policy limits it), not denied or silently collapsed into `unavailable`.
- Invocation cancellation releases resources and is idempotent.
- Resolver selection is deterministic and explained in diagnostics.
- Pairing alone grants no optional capability or workspace ownership.
- Grant issuance names an authenticated issuer and is signed; the coordinator cannot mint grants.
- Grants are `COSE_Sign1` tokens with `jti`, `cap_uri`, `op`, `nbf`, `exp`, `epoch_id` (session `generation`) and optional `cnf`; delegation depth is ≤3 and each hop only attenuates.
- A token with `cnf` requires proof of possession on invocation; a missing or mismatched key is rejected.
- Availability reports `available`, `busy`, `restricted` or `unavailable`; `restricted` is never collapsed into `busy` or `denied`.
- Expired, revoked and stale-revocation grants are denied; bounded offline windows are explicit.
- Browser files and camera consumers receive scoped grants, not device-wide access.
- `CapabilityResolver` and `ProfileResolver` have separate, documented responsibilities.
- Capability and workspace audit events are recorded locally without sensitive payloads.

## Options considered

| Option | Why not chosen |
| --- | --- |
| Device-wide permissions | Violates least privilege and makes revocation all-or-nothing |
| Central ACL server | Breaks offline use and makes the coordinator an authority |
| Nested-JWT UCAN | Adds DID resolution and per-hop overhead; COSE satisfies the scope |
| Long-lived bearer tokens | Cannot be bounded to a session generation or proof-of-possession |
| Scoped `COSE_Sign1` grants with leases, `jti`, `cnf` and short expiry | Chosen: offline verification, attenuable, revocable and bound to the caller |

## Out of scope

- AI tool discovery and intent planning.
- Multi-user role administration.
- Cross-organization capability federation.
- Automatic installation of third-party capability providers.

---

<!-- source: docs/adr/013-multi-transport-and-connectivity.md -->

# ADR-013: Multi-transport architecture and connectivity negotiation

- **Status:** Accepted — benchmark and qualification gates required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-03
- **Updated:** 2026-11-03 — control, data, media and presentation separated
- **Updated:** 2026-11-03 — research update: WebTransport Baseline 2026, transport evolution negotiation, SAB fallback
- **Updated:** 2026-11-03 — peer review: ephemeral WebTransport certificate rotation and dual-hash advertisement
- **Updated:** 2026-11-03 — peer review round 3: signed/pairing-only cert hashes; WebTransport Baseline date and WKWebView qualification gate
- **Updated:** 2026-11-06 — ADR-021 adopts Iroh for the native peer data plane with explicit self-hosted relay policy; browser remains WebSocket
- **Deciders:** Engineering lead, transport owner
- **Scope:** Transport adapters, control/data/media planes, browser and native transport sequencing, WebTransport, relay policy
- **Supersedes:** None
- **Amends:** ADR-005 transport sequencing only; display profiles and Cast messaging remain
- **Related:** ADR-001, ADR-004, ADR-005, ADR-008, ADR-010, ADR-011, ADR-012, ADR-014, ADR-015, ADR-016, ADR-017

## Context

ADR-005 establishes WebSocket and WebRTC as the transport baseline. The device-fabric and browser-endpoint releases add constraints:

- Browser receivers require secure contexts and, for threaded Wanix/WASM, cross-origin isolation and `SharedArrayBuffer`.
- mDNS and local-network discovery are restricted in browsers.
- WebRTC adds ICE, signaling and TURN complexity.
- WebTransport is Baseline 2026 and a named browser-to-host candidate, but it is not required and its wire protocol is still evolving.
- Cast uses custom messaging and cannot be treated as a WebRTC browser.

Transport choice must follow measured need. It must not become a prerequisite for the first usable workspace. A browser endpoint must start with the single-threaded profile when cross-origin isolation or `SharedArrayBuffer` is unavailable.

## Decision

### 1. Transport adapters implement one logical contract

Define a transport adapter interface covering:

- session open and close;
- control channel;
- input channel;
- optional bulk-transfer channel;
- optional media channel;
- reconnect and generation handling;
- capability and latency reporting.

The logical message model is independent of transport. Transport choice must not change input or workspace semantics.

### 1.1 Control, data, media and presentation are separate planes

| Plane | Carries | Examples |
| --- | --- | --- |
| Control | identity, discovery, policy, workspace coordination, lifecycle | pairing, capability leases, placement, runtime status |
| Data | inputs, files, resource transfer, application data | pointer frames, file chunks |
| Media | audio and video streams | camera, microphone, remote surface |
| Presentation | visual composition and interaction | shell, windows, cursor, display endpoint |

- Control must not become the bulk-data path.
- The workspace store and orchestrator are not in the presentation plane.
- Media and bulk transfer must not block control or input.
- A transport adapter may carry more than one channel but must preserve the plane separation.
- Workspace semantics must not depend on which plane or transport carries a message.

### 2. Sequence transports by evidence

| Phase | Transport | Status |
| --- | --- | --- |
| Workspace release | Native IPC / loopback | Local control and presentation |
| Device fabric | WebSocket + TLS | Control and coordinator baseline |
| Device fabric | WebRTC data channels | Preferred direct device data path |
| Device fabric | QUIC | Native direct candidate, qualified by benchmark |
| Browser endpoint | Loopback HTTP/WS to local agent | Required browser bootstrap |
| Browser endpoint | WebTransport over HTTP/3 | Baseline 2026; candidate for browser data, not required |
| Display release | Cast custom messaging | Development-only until hardware qualification |
| Display release | Existing AirPlay/external-display path | Fallback endpoint |
| Later | WebTransport as primary data path | Only after benchmark and wire-version review |
| Later | WebRTC/QUIC relay | Encrypted fallback when direct connectivity fails |
| Future | libp2p adapter | Optional, never mandatory |

The device fabric requires a direct data path. It does not require relay. If a direct path cannot be established, the session fails closed with a diagnostic rather than silently using a control-plane relay.

**Amendment (2026-11-06):** ADR-021 adopts Iroh for the native peer data plane. The default is direct-only; product relay support requires an explicit self-hosted HTTPS relay configuration. The public n0 relay is not a product default. The browser endpoint remains on WebSocket.

### 2.1 WebTransport is available but still optional

WebTransport is Baseline 2026 in current browsers, including Safari 26.4 and later, and the W3C specification reached Candidate Recommendation in July 2026. It is a named candidate for the browser-to-host data channel because it provides multiple streams, datagrams and lower head-of-line blocking than WebSocket.

It is not a requirement:

- The browser endpoint must work over loopback WebSocket before WebTransport is enabled.
- Transport negotiation must advertise WebTransport support and fall back explicitly.
- HTTP/3, certificates, proxies and NAT behavior are qualified per deployment.
- The IETF wire protocol and browser API may still change; version negotiation must cover transport bindings, not only ADFP semantics.
- WebTransport does not replace AD-RUNTIME, AD-RESOURCE or capability authorization semantics.

### 2.2 Ephemeral certificate rotation for LAN WebTransport

A LAN host has no publicly trusted CA certificate. WebTransport accepts a self-signed certificate through `serverCertificateHashes`, subject to the W3C rule that the certificate use ECDSA and have a validity period no longer than 14 days.

- Every host running a WebTransport listener generates an ephemeral **ECDSA P-256** certificate with a **7-day** validity at startup.
- The certificate rotates every **5 days** with a **48-hour dual-hash overlap**: mDNS TXT records and pairing payloads advertise both `certhash_current=<sha256>` and `certhash_next=<sha256>`.
- The current SHA-256 fingerprint may also be served over an authenticated bootstrap endpoint or a signed advertisement; it is never accepted from an unsigned mDNS TXT record alone.
- A client accepts a certificate hash only from the pairing payload or a signed advertisement for that device, and pins it for the session; an unknown, unsigned or mismatched hash fails closed.
- Expired, more-than-14-day or non-ECDSA certificates are rejected before connection.
- Rotation does not invalidate an established session; new sessions use the newest advertised hash.

Browser support for `serverCertificateHashes` is a qualification gate, not an assumption. WebTransport reached Baseline in March 2026, but `serverCertificateHashes` availability differs: Chrome 100+, Firefox 125+, and Safari/iOS 26.4+. Before the WKWebView shell enables WebTransport:

- the target runtime must expose `WebTransport` and accept `serverCertificateHashes` with an ECDSA P-256 certificate;
- the shell must verify the certificate hash against the pairing payload, not merely against the handshake;
- if the gate fails, the shell uses the loopback WebSocket path and reports `webtransport_unqualified` in diagnostics.

A native controller may use WebTransport over the LAN once its own qualification passes; this does not relax the browser gate.

### 3. WebRTC channel semantics

When WebRTC is adopted:

- **Control:** reliable, ordered, for session, capability, window and lifecycle messages.
- **Input:** unordered and partially reliable, for pointer movement and other stale-tolerant input.
- **Bulk:** reliable, ordered, for files and resource transfer.
- **Media:** WebRTC media tracks for audio, video, camera and microphone.

Clicks, key releases, text commits and lifecycle transitions must not be sent only on an unreliable channel.

### 4. Cast is not a WebRTC path

Cast uses the existing custom message channels and compact JSON profile. Do not attempt WebRTC inside the Cast receiver sandbox.

Cast remains development-only until physical Chromecast or Google TV qualification passes. Cast is not a browser endpoint dependency.

### 5. Browser receiver requirements are part of transport design

A browser endpoint must account for:

- HTTPS or a secure-context equivalent;
- COOP/COEP headers for cross-origin isolation where threaded WASM is requested;
- `SharedArrayBuffer` availability detection with a single-threaded fallback;
- hosting of receiver assets;
- QR or authenticated rendezvous instead of mDNS;
- browser permission prompts for camera, microphone and clipboard.

In the browser-endpoint release the local host agent serves the receiver over loopback, as specified in ADR-014. A hosted endpoint is not part of that release. Any future hosted endpoint must use a first-party origin, pinned assets with SRI, a strict CSP, a documented update process and a pairing-key threat model. If these cannot be satisfied, the external-display path remains the fallback.

### 6. Connectivity is direct-first, relay-second

The connectivity policy is:

1. Local loopback or local direct connection.
2. Direct peer-to-peer connection over WebRTC or QUIC.
3. Encrypted relay for control and data, post-MVP.
4. Video relay only when necessary.

No relay or TURN service is implemented in this cycle. The coordinator may provide signaling and connection hints but is not the data-plane relay. Relay economics and privacy must be measured before a free-tier promise is made.

### 7. No plaintext fallback and no stuck input

- Plain `ws://` is prohibited outside loopback.
- Transport disconnect, focus loss and generation changes release pressed keys and buttons.
- Input frames are bounded and validated at the transport boundary.
- Stale pointer samples may be dropped; required control and key events may not be silently lost.

## Consequences

### Positive

- The browser endpoint can be built without committing to WebRTC or QUIC.
- Transport experiments are isolated behind adapters.
- Cast remains compatible with its constrained channel.
- Input semantics remain stable across transports.

### Negative

- WebSocket may not meet every future latency or peer-to-peer requirement.
- Adding WebRTC later requires signaling, ICE and TURN work.
- Browser isolation and hosting may block the browser endpoint release.
- `SharedArrayBuffer` or COOP/COEP failures force the single-threaded profile.
- WebTransport availability varies by browser, network and server, so it cannot replace WebSocket yet.
- Multiple transport adapters increase qualification effort.

## Acceptance gates

- A direct browser session meets the defined control and input budget for the supported matrix.
- The browser receiver proves or disproves COOP/COEP and secure-context viability.
- The browser endpoint starts in single-threaded mode without `SharedArrayBuffer` and only selects the threaded profile when isolation is confirmed.
- A direct WebRTC/QUIC/WebTransport versus WebSocket benchmark records p50/p95 latency, CPU, reconnect time and battery impact.
- WebTransport negotiation and fallback are tested on the supported browser matrix.
- A WebTransport LAN endpoint presents an ECDSA P-256 certificate valid ≤14 days, rotates every 5 days and advertises current and next hashes during the 48-hour overlap; unknown, unsigned or expired hashes are rejected.
- WKWebView WebTransport qualification passes (`WebTransport` plus `serverCertificateHashes`, ECDSA P-256, pinned hash from pairing); on failure the shell uses loopback WebSocket and reports `webtransport_unqualified`.
- Concurrent bulk transfer does not create visible pointer latency.
- Disconnect, focus loss and generation changes produce no stuck keys or buttons.
- A failed direct path fails closed; no relay is silently used in the MVP release.
- Cast remains development-only until hardware qualification passes.
- No plaintext LAN transport exists.

## Options considered

| Option | Why not chosen |
| --- | --- |
| WebSocket only | No datagram path, weaker loss handling and no QUIC multiplexing for the input/PTY mix |
| WebRTC first | Requires signaling, ICE and TURN work before a second device ships |
| Require WebTransport | Not qualified in every target browser or network; would block the baseline |
| Layered selection: loopback/WebSocket, WebRTC/QUIC/WebTransport where qualified, relay only when authorized | Chosen: each path is measured and failure is explicit |
| Silent relay fallback | Hides cost, latency and trust changes from the user |

## Out of scope

- Implementing relay or TURN before measured need.
- Making WebTransport, WebRTC, QUIC or libp2p mandatory.
- Production WebRTC relay infrastructure and pricing.
- Production Cast qualification without hardware.
- Multi-user traffic routing or group media.

---

<!-- source: docs/adr/014-browser-endpoint-topology.md -->

# ADR-014: Browser endpoint topology and host service

- **Status:** Accepted — endpoint and host-service qualification required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-03
- **Updated:** 2026-11-03 — browser re-scoped as a presentation endpoint; local agent is not workspace authority
- **Updated:** 2026-11-03 — peer review: client-only browser WebTransport, reverse-stream registration and Happy Eyeballs fallback
- **Updated:** 2026-11-03 — peer review round 3: browser dials loopback WebSocket only; WebTransport and 300 ms fallback are native-controller paths
- **Deciders:** Product owner, engineering lead, security owner
- **Scope:** Browser endpoint, local host service, coordinator, certificates, browser identity storage, presentation authority
- **Supersedes:** None
- **Amends:** ADR-001, ADR-005, ADR-013
- **Related:** ADR-004, ADR-009, ADR-011, ADR-012, ADR-015, ADR-016, ADR-017, ADR-018

## Context

AirDesk needs a browser endpoint that can present a workspace on a machine without installing a native receiver UI. A browser cannot accept arbitrary inbound connections, cannot scan its own QR code usefully, and cannot be an always-on workspace server. An iOS app cannot remain an always-on listener while suspended.

The revised blueprint changes the browser's role:

- a browser is a display endpoint, not the canonical workspace owner;
- a local agent is a host service that exposes the endpoint and participates in the device fabric;
- the workspace remains independent of both, per ADR-016;
- the browser endpoint follows the personal device fabric, not the first workspace release.

## Decision

### 1. Browser endpoint topology

```text
Controller devices (iPhone / iPad / other agents)
        |
        |  identity, presence, pairing and signaling
        v
  AirDesk coordinator
        |
        |  registry, signaling, signed revocation
        v
Local AirDesk host agent
        |
        |  loopback browser session
        v
Browser presentation endpoint
```

- A local host agent runs on the machine that provides the browser endpoint.
- The agent serves the browser shell and desktop assets over loopback.
- The agent participates in the device fabric as a host, not as the workspace owner.
- Controllers pair through the coordinator or a QR bootstrap.
- Direct data is preferred; coordinator relay is post-MVP.
- The browser renders a display session supplied by the host agent and orchestrator.

### 2. Browser and agent do not own the workspace

- Workspace identity and desired state are defined by ADR-016.
- The browser is a presentation consumer and may persist presentation preferences locally.
- The local agent may host a runtime provider and local resources; it does not own workspace identity.
- A browser reload, reload failure or endpoint replacement does not create or delete the workspace.
- A host agent failure makes the endpoint unavailable; it does not delete the workspace.
- The coordinator is never the workspace authority.

### 3. The browser loads first-party local code only

In the MVP browser-endpoint release:

- the browser shell is served by the local host agent;
- the loopback origin is the only origin trusted to load executable shell assets;
- the browser-facing asset server binds to loopback only;
- the agent's authenticated controller listener may bind to LAN interfaces, but it does not serve browser assets there;
- loopback HTTP is acceptable only when isolation headers, Host/Origin checks and a per-session token are enforced; otherwise the agent uses locally trusted TLS.

A future hosted endpoint is a separate decision and requires:

- a first-party hosted origin;
- version pinning and SRI for executable assets;
- a strict CSP;
- a documented update and revocation process;
- a pairing-key threat model for a remote-origin page.

A hosted endpoint still does not become the workspace authority.

### 4. Coordinator responsibility remains narrow

The coordinator provides:

- device registration and presence;
- pairing/signaling exchange;
- short-lived session coordination;
- signed revocation distribution;
- optional connection hints.

The coordinator must not:

- receive workspace contents or terminal output;
- receive long-lived private keys;
- mint capability grants or leases;
- own workspace identity or desired state;
- become the data-plane relay in the MVP.

A coordinator compromise must not expose workspace files or device private keys. It may expose metadata and availability.

### 5. Browser identity is explicit and recoverable

- Ed25519 is the default identity algorithm where WebCrypto support exists.
- P-256 is the fallback where Ed25519 is unavailable.
- Browser private keys are non-extractable where supported and are stored in IndexedDB or OPFS.
- If browser storage is evicted, the browser identity is lost. The user must re-pair; the app must not silently rotate identity.
- A browser identity is device/browser-profile scoped, not an account or workspace identity.
- A lost browser identity does not revoke other devices or grant access to workspace state.

### 6. Display sessions are temporary presentations

- A workspace may have zero, one or many display sessions.
- Each browser endpoint creates a display session for a workspace.
- The display session stores presentation state, viewport, focus and controller attachments.
- Window layout preferences may be persisted by the workspace; transient display state is session-scoped.
- Multiple controllers may attach under ADR-015.
- A display session cannot write canonical workspace state.

### 7. Certificates and secure context

- Loopback sessions use loopback trust rules and enforce Host/Origin checks and isolation headers.
- Coordinator connections use HTTPS/WSS with a publicly trusted certificate.
- Direct peer connections use authenticated TLS 1.3 or DTLS.
- There is no plaintext LAN fallback.
- A LAN-reachable browser asset server requires a separately documented certificate model and is not part of the MVP.
- The agent's LAN controller listener is authenticated and encrypted; it is not a browser asset origin.

### 7.1 The browser dials its loopback agent only

A browser endpoint cannot accept inbound connections and is not a peer on the device fabric. In v1 it dials exactly one endpoint: the **loopback agent** embedded in the same app (the native process serving the page), over `ws://127.0.0.1:<port>` with strict origin and token checks. It does not dial a native/iOS device, a coordinator, or a LAN peer, and no native/iOS device is a browser host.

- The loopback WebSocket is the browser transport. It is ordered and reliable; packed movement frames ride its binary channel and stale movement is discarded by `seq`.
- WebTransport is a **native controller ↔ LAN agent** path, not a browser path. The browser does not attempt WebTransport in v1, so `serverCertificateHashes` support is not on the browser critical path.
- The 300 ms fallback belongs to the native controller path: a native controller tries WebTransport first and falls back to WebSocket when UDP is blocked. The browser has nothing to fall back to and fails closed if loopback is unavailable.
- If loopback fails, the endpoint fails closed with a typed diagnostic; it does not silently use a relay.
- After connecting, the browser registers as a display sink by opening a persistent bidirectional control stream with the loopback agent.
- The loopback agent, not the browser, dials remote peers over the fabric on the browser's behalf. The host pushes window, runtime and surface updates over the loopback session; it never dials the browser directly.
- The browser cannot become a listener, workspace host or coordinator.

### 8. Threat boundaries are explicit

The local agent, coordinator and browser endpoint add trust boundaries:

- compromised local agent;
- compromised coordinator;
- malicious browser origin;
- QR replay or session fixation;
- stale or revoked device;
- untrusted display metadata;
- browser storage eviction;
- coordinator metadata correlation;
- browser endpoint attempting to act as workspace authority.

SEC-04 must cover these before the browser endpoint is qualified.

## Consequences

### Positive

- The browser endpoint avoids remote-origin executable code.
- The topology respects iOS suspension and browser inbound restrictions.
- The workspace remains independent of the endpoint and host service.
- The coordinator remains a control plane, not a content or workspace authority.
- Multiple controllers can attach without transferring workspace ownership.

### Negative

- The browser endpoint requires a local host agent; it is not zero-install.
- A coordinator service is required for pairing and presence.
- Browser identity can be lost with storage eviction and requires re-pairing.
- Multi-controller behavior still requires ADR-015 arbitration.
- Relay and cross-network operation are deferred.

## Acceptance gates

- A browser loads the shell from the local host agent over loopback with isolation headers and no remote executable assets.
- The browser endpoint can present and reconnect a workspace without becoming its authority.
- A host-agent failure leaves the workspace definition intact.
- Controllers pair through the coordinator or QR bootstrap.
- Direct data works when connectivity allows; no relay is silently used.
- The browser endpoint dials only its loopback agent over WebSocket; it never accepts inbound connections, dials a LAN or native device, or uses WebTransport in v1.
- A native controller tries WebTransport and falls back to WebSocket within 300 ms when UDP is blocked; the fallback is not a browser behavior.
- Coordinator compromise cannot expose workspace content, terminal output or device private keys.
- Browser identity eviction produces a re-pair flow, not a silent identity change.
- Two controllers attach with distinct cursors and explicit keyboard focus.
- No plaintext LAN transport exists.
- SEC-04 covers agent, coordinator, browser origin, pairing and revocation.

## Options considered

| Option | Why not chosen |
| --- | --- |
| Hosted receiver as workspace host | Remote-origin executable code, pairing-key exposure and workspace authority in the wrong place |
| Phone-hosted LAN HTTPS | iOS suspension, local-network permission, certificate trust and unstable availability |
| Localhost-only agent | No multi-device registry or coordinator; insufficient for the device fabric |
| Browser as canonical workspace host | Violates workspace independence and makes presentation state authoritative |

## Out of scope

- Hosted browser endpoint as workspace host.
- Coordinator-owned workspace content.
- Cross-device state synchronization.
- Relay/TURN implementation and pricing.
- Android TV or native TV endpoints.

---

<!-- source: docs/adr/015-session-ownership-and-multi-controller.md -->

# ADR-015: Workspace ownership, session ownership and multi-controller

- **Status:** Accepted — ownership and arbitration gates required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-03
- **Updated:** 2026-11-03 — workspace, session and controller ownership separated
- **Updated:** 2026-11-03 — peer review: epoch-fenced input leases and controller role taxonomy
- **Updated:** 2026-11-03 — peer review round 3: display-sink epoch ownership, pinned-role limits, guarded `force_preempt`, `EpochRejected`
- **Amended by:** ADR-020 (workspace host role and authority handoff)
- **Deciders:** Product owner, engineering lead
- **Scope:** Workspace ownership, display-session ownership, controller attachment, cursor identity, keyboard focus, input arbitration
- **Supersedes:** None
- **Amends:** ADR-001, ADR-008, ADR-014
- **Related:** ADR-009, ADR-010, ADR-011, ADR-012, ADR-016, ADR-017, ADR-018, ADR-020
- **Counters:** `docs/architecture/identifiers-and-counters.md`

## Context

Ownership language is fragmented across ADRs for Cast sessions, AD-LINK, credentials, browser endpoints and workspace persistence. The revised blueprint requires three distinct concepts:

- **workspace ownership** — the persistent logical environment;
- **session ownership** — the authority over one active display session;
- **controller attachment** — an endpoint currently providing input.

These must not be conflated. A controller is not a collaborator. A display session is not a workspace.

## Decision

### 1. Three ownership layers

| Layer | Meaning | Authority |
| --- | --- | --- |
| Workspace ownership | Persistent logical environment and desired state | ADR-016 workspace model |
| Session ownership | One active presentation session and its lifecycle | `SessionCoordinator` under ADR-017 |
| Controller attachment | An endpoint contributing input to a session | This ADR |

- Device trust is not workspace ownership.
- A controller attachment is not workspace membership.
- A display session cannot write canonical workspace state.
- Multiple controllers do not imply multiple workspace owners.
- Multi-user collaboration requires a separate membership and role model.

### 2. Session vocabulary

| Term | Meaning | Owner |
| --- | --- | --- |
| Device identity | Stable key-bound identity | ADR-011 |
| Workspace | Persistent desired state and resources | ADR-016 |
| Display session | Time-bounded presentation of a workspace | ADR-014 and this ADR |
| Controller | Endpoint currently providing input | This ADR |
| Capability lease | Bounded authorization to use a capability | ADR-012/018 |

- AD-LINK is the canonical ADFP session-establishment vocabulary.
- ADR-011 supplies identity, pairing and credentials.
- ADR-001's Cast v2 handshake is a transport-specific legacy handshake.
- AD-LINK must state whether it wraps or subsumes Cast v2; it may not define a second incompatible session model.

### 3. Workspace ownership survives session changes

- Closing a display session does not close or delete the workspace.
- A controller disconnect does not change workspace ownership.
- A revoked device loses trust; it does not delete the workspace.
- Replacing a browser endpoint creates a new display session for the same workspace.
- Workspace recovery is owned by the orchestrator and workspace store, not the session coordinator.

### 4. Multi-controller is the default for a personal workspace

- Each controller gets a stable session-scoped cursor identifier.
- Each cursor has a user-visible device label and a distinct color.
- Cursor color is assigned deterministically per session and device ID.
- A controller may move its pointer without stealing another controller's pointer.
- Pointer clicks apply at that controller's cursor position.
- A controller may disconnect without cancelling another controller's cursor.
- A device joining as a controller is not automatically a collaborator.

### 4.1 Controller roles and epoch-fenced leases

Every controller holds one runtime role per seat. The `SessionCoordinator` co-located with the display sink maintains a monotonically increasing `lease_epoch: uint64` and an `active_controller_id` for that display session. `lease_epoch` is session state, is never persisted in the workspace manifest, and resets with each new `generation` (ADR-020 §2).

| Role | Count | Authority |
| --- | --- | --- |
| `PRIMARY_DRIVER` | 1 per seat | Exclusive write lease for the shared cursor and active-window keyboard/text focus |
| `PINNED_SURFACE_DRIVER` | 0..K per workspace | Pointer, touch and scroll input scoped to one window (`target_window_id`) or PTY (`target_pty_id`). No keyboard, text or focus authority |
| `PASSIVE_OBSERVER` | 0..M per workspace | Receives state/preview frames; cannot emit input until it requests a lease |

The **shared cursor** is the single workspace-visible pointer position for a display session. Only the `PRIMARY_DRIVER` writes it. In multi-input mode other controllers may render local cursors for their own feedback, but those cursors do not move the shared cursor and do not imply input authority over the active window.

Lease state machine:

| Current | Trigger | Guard | Action and broadcast | Next |
| --- | --- | --- | --- | --- |
| `LEASE_ACTIVE(C_A, E)` | `C_B` sends `RequestLease(PRIMARY)` | `C_A` idle >500 ms, or `C_B.force_preempt` accepted under the guard below | `epoch = E+1`; inject `ReleaseAllButtonsAndModifiers()`; broadcast `LeaseChanged(C_B, E+1)` | `LEASE_ACTIVE(C_B, E+1)` |
| `LEASE_ACTIVE(C_A, E)` | `C_B` sends a reliable input edge with `epoch < E` | `frame.epoch != E` | Reject with `EpochRejected(current_epoch = E)`; increment `stale_epoch_drops`; a packed movement frame with a stale epoch is dropped silently | `LEASE_ACTIVE(C_A, E)` |
| `LEASE_ACTIVE(C_A, E)` | `C_A` disconnects or misses 3 × 1 s heartbeats | `now - C_A.last_seen > 3000 ms` | `epoch = E+1`; inject `ReleaseAllButtonsAndModifiers()`; promote the highest-priority standby or enter `LEASE_UNCLAIMED(E+1)` | `LEASE_UNCLAIMED(E+1)` |

Rules:

- Every packed movement frame carries `lease_epoch_lo` and every reliable input edge carries `lease_epoch`; frames whose epoch does not match the current session epoch are discarded before dispatch. A stale reliable edge is answered with `EpochRejected(current_epoch)` so the controller can resynchronize; a stale movement frame is dropped without a reply.
- A leadership transition increments the epoch and synthesizes a full button/modifier release before the new lease is granted.
- `PINNED_SURFACE_DRIVER` may send pointer, touch and scroll input only for its scoped target. It does not move the shared cursor and cannot emit keyboard, text, focus or any event that changes active-window focus. Focus and text remain exclusively with `PRIMARY_DRIVER`.
- Cursor ownership remains multi-device in multi-input mode; the primary lease governs keyboard/text focus and shared-cursor authority.
- A controller cannot grant itself a lease or reuse an epoch.
- `force_preempt` is privileged and guarded: the controller must present explicit user confirmation on the requesting device, the coordinator rate-limits it to one accepted preemption per controller per 10 seconds, and every accepted or rejected attempt is recorded in the audit log with both controller identities and the old/new epoch. A `force_preempt` without confirmation is rejected as `PreemptionNotConfirmed`.
- `lease_epoch` belongs to the display session's `SessionCoordinator`, not to the workspace host. A new `generation` starts at a fresh lease state; a reconnecting controller must re-request a lease rather than assume its previous epoch.

### 5. Keyboard and text focus are single-owner

- Exactly one controller owns keyboard and text focus at a time.
- Pointer ownership remains multi-device.
- Focus handoff is explicit: tap the workspace focus target on the desired controller, or use a controller-mode action.
- The focused controller is visibly indicated.
- When focus changes, the previous owner releases modifiers and committed text state.
- A disconnected keyboard owner releases all pressed keys.
- Input from a non-focus controller for keyboard, text or focus events is rejected.

### 6. Input modes are user-selectable

| Mode | Behavior |
| --- | --- |
| Multi-input | Multiple cursors; one keyboard owner; default |
| Single-input | One controller controls pointer and keyboard; others may request control |

Mode changes are session-scoped and visible. The mode must not silently change because a device disconnected.

### 7. Input arbitration is ordered and source-tagged

- Every reliable input event carries `session_id`, `generation`, `sender_device_id`, `controller_id`, `input_source`, sequence and `lease_epoch`. Packed movement frames carry `lease_epoch_lo` and `seq`; the receiver derives session, generation and controller from the authenticated connection (ADR-008).
- Stale generations, stale `lease_epoch` values and duplicate sequences are rejected.
- Pointer movement may be coalesced per controller.
- Clicks, key releases, text commits and focus changes are never silently dropped.
- Input from a revoked or expired controller is rejected.
- Stuck-key cleanup runs on disconnect, focus loss and generation change.
- The wire fields are owned by ADR-008; this ADR owns their arbitration semantics.

### 8. Coordinator and runtime do not arbitrate content

The coordinator may coordinate membership, presence and handoff requests. A runtime provider may route input to an application. Neither owns cursor positions, focus state or workspace content.

## Consequences

### Positive

- Workspace, session and controller ownership are unambiguous.
- Workspace state survives display and controller changes.
- Makes multi-device presentation behavior testable.
- Avoids conflicting keyboard input while allowing parallel pointers.
- Prevents multi-controller support from being mistaken for collaboration.

### Negative

- Multi-pointer UI, labels and colors add design and testing work.
- Keyboard focus handoff needs clear affordances.
- Input arbitration adds state to the shell and protocol.
- Single-input mode still needs a fair control-request flow.

## Acceptance gates

- Workspace identity and ownership survive display-session close and controller disconnect.
- Two controllers attach to one display session with distinct cursors and labels.
- Simultaneous pointer movement does not move or steal the other cursor.
- Only one controller owns keyboard/text focus; handoff releases modifiers.
- Disconnect and generation changes release pressed keys and buttons.
- A leadership change increments `lease_epoch` and synthesizes a full button/modifier release before the new lease is active.
- A reliable edge with a stale `lease_epoch` is answered with `EpochRejected(current_epoch)` and counted; a packed movement frame with a stale epoch is dropped silently. A `PINNED_SURFACE_DRIVER` cannot move the shared cursor or emit keyboard/text/focus input.
- `force_preempt` without device confirmation is rejected; accepted attempts are rate-limited and audited.
- A new `generation` resets `lease_epoch` and no earlier epoch is accepted.
- Single-input mode can be entered and exited without stale cursors.
- Revoked controllers cannot inject input.
- Pairing and controller attachment do not grant workspace ownership or collaboration rights.
- AD-LINK, ADR-001, ADR-011 and ADR-016 use one ownership vocabulary and state the Cast v2 relationship.

## Options considered

| Option | Why not chosen |
| --- | --- |
| Single controller only | Rejected; product direction is a parallel multi-device workspace |
| Multiple cursors and multiple keyboard owners | Conflicting text entry and focus semantics |
| Per-device independent keyboards | Higher complexity; no clear MVP consumer |
| Controller attachment implies workspace ownership | Conflates session role with persistent workspace authority |

## Out of scope

- Collaborative document editing.
- Multiple simultaneous keyboard owners.
- Shared clipboard policy.
- Cross-device workspace synchronization.
- Multi-user workspace membership and roles.
- Coordinator-owned workspace metadata.

---

<!-- source: docs/adr/016-workspace-domain-model-and-authority.md -->

# ADR-016: Workspace domain model and authority

- **Status:** Accepted — domain schema and recovery gates required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-03
- **Updated:** 2026-11-03 — peer review: single-writer workspace sequencer and geometry LWW reconciliation
- **Updated:** 2026-11-03 — peer review round 3: v1 geometry authority is host receive order; LWW deferred to Release 4
- **Amended by:** ADR-020 (workspace host role and authority handoff)
- **Deciders:** Product owner, engineering lead
- **Scope:** Workspace identity, desired state, observed state, resource references, ownership, recovery domains
- **Supersedes:** None
- **Amends:** ADR-001, ADR-005, ADR-009, ADR-014, ADR-015
- **Related:** ADR-004, ADR-010, ADR-011, ADR-012, ADR-017, ADR-018, ADR-019, ADR-020
- **Counters:** `docs/architecture/identifiers-and-counters.md`

## Context

AirDesk has decisions for runtimes, display profiles, input, persistence and device connectivity, but no single domain model that establishes what the persistent thing is.

Without that model, workspace state drifts toward whichever component is active: the native app, the Wanix namespace, the desktop shell, a Cast receiver, a browser endpoint or a display session. That makes portability, recovery and multi-device presentation impossible to reason about.

The revised blueprint establishes the workspace as the primary domain object. This ADR makes that authority explicit.

## Decision

### 1. Workspace is the persistent logical environment

A workspace is not a VM, framebuffer, runtime process, display session or device.

It has:

- stable workspace identity;
- an owner;
- schema version and revision;
- application definitions and desired instance state;
- layout and presentation preferences;
- execution bindings and placement preferences;
- resource references;
- recovery metadata;
- optional synchronized state in a later release.

The workspace remains meaningful when every device, runtime and display session is disconnected.

### 2. Workspace identity is independent of all realization details

- `WorkspaceId` is stable and is not derived from a device, runtime, session or display.
- A workspace may be opened on a different endpoint without changing identity.
- A device failure or runtime failure does not delete the workspace.
- A display session is a temporary presentation of a workspace.
- A runtime binds to a workspace; it does not define it.
- A browser endpoint is a presentation consumer, never the canonical owner.

### 3. Manifest represents desired state

The versioned manifest describes what the user wants:

```text
Workspace
  id, schemaVersion, revision, owner, metadata
  applications[]
  instances[]          -> desiredState, placement, configuration
  layout
  preferences
  executionBindings[]
  resources[]
  recovery
```

Observed state is stored separately and never written into the desired-state manifest:

```text
ApplicationInstanceStatus
  instanceId
  observedState
  runtimeProviderId, runtimeInstanceId, deviceId
  lastHeartbeat, lastError
```

A disconnected device makes an instance `unavailable`; it does not remove the instance definition or the workspace.

### 4. Ownership is layered

| Layer | Owns | Does not own |
| --- | --- | --- |
| Workspace owner | Workspace identity, desired state, membership in a later release | Runtime process or display session |
| Device | Local resources, platform permissions, device identity | Workspace identity or another device's state |
| Runtime provider | Execution environment and runtime lifecycle | Workspace identity, persistence or placement policy |
| Display session | Presentation state, focus and controller attachment | Canonical workspace state |
| Capability lease | Bounded authorization to use a capability | Workspace ownership |

A paired device is not a workspace collaborator. A controller is not a workspace owner.

### 5. Resources are references, not assumptions

```text
ResourceReference
  id
  kind: file | document | database | application-data | runtime-volume
  providerId
  resourceId
  accessPolicy
  persistence
```

A workspace does not assume that all resources live on the device that happens to be displaying it. Local, remote and later synchronized storage use the same reference model.

### 6. Recovery domains are independent

Recovery must distinguish:

1. Workspace recovery — desired state and metadata.
2. Runtime recovery — a provider restarting or reconnecting an instance.
3. Display session recovery — reconnecting or replacing presentation.
4. Device attachment recovery — a device or capability becoming available again.

A display reconnect must not recreate the workspace. A runtime crash must not erase application definitions. A device disconnect must not revoke workspace ownership.

### 7. Initial authority is local and explicit

- Release 1 stores the workspace locally and uses a single local authority, placed on the `WorkspaceHost` defined by ADR-020.
- Authority is split by duty: the host commits and sequences structure; the display session's `SessionCoordinator` arbitrates input leases; the provider device or workspace owner approves root grants (ADR-020).
- A future synchronization service introduces explicit membership and conflict policy.
- The coordinator is not the workspace authority.
- No runtime provider may claim authority over workspace identity or persistence.

### 7.1 Structural mutations use a single-writer sequencer

The workspace host is the **Single-Writer Sequencer** for structural mutations: creating or closing windows, attaching runtimes, changing `DisplayProfile`, and editing application definitions.

- Each accepted structural transition receives a contiguous `workspace_seq: uint64`.
- An update carries the expected `workspace_seq`; a stale sequence is rejected and the caller reloads.
- Only the workspace host assigns `workspace_seq`; display sessions, runtimes and browser endpoints never do.
- High-frequency window drag/resize geometry may render optimistically on the controller, but the authoritative order is the order the workspace host **receives** updates. The host applies the latest received value for a geometry field; it does not compare `lease_epoch`, client timestamps or client counters in v1 (ADR-020).
- `(lease_epoch, client_seq)` Last-Writer-Wins is not a v1 rule. It is reserved for the Release 4 synchronization layer, where updates from multiple hosts must be merged without a single receive order.
- LWW, when introduced, applies only to geometry fields; application definitions, ownership and resource bindings remain single-writer and are never LWW-merged.
- A reconciled geometry update must not advance or reorder `workspace_seq`.
- The sequencer is local in Release 1; a future synchronization service preserves the same invariant per workspace.
- Geometry updates are not accepted while the workspace host is unreachable; the display may hold them as session-local presentation state and offer them on reconnect (ADR-020 §5).

### 8. Schema and evolution are mandatory

- Workspace, application, capability and resource schemas are versioned independently.
- Migrations preserve the last readable revision.
- Unknown optional fields are preserved where practical.
- A schema version mismatch fails closed with a typed error.

## Consequences

### Positive

- Workspace state becomes portable across endpoints and providers.
- Multiple display sessions can present one workspace.
- Device and runtime failure no longer implies workspace loss.
- Runtime replacement and distributed execution become possible incrementally.
- Device pairing cannot be mistaken for collaboration.

### Negative

- Requires a versioned domain schema and migrations.
- Requires reconciliation between desired and observed state.
- Requires explicit resource ownership and recovery semantics.
- Adds a coordination layer above the existing session lifecycle.
- Cross-device synchronization remains deferred.

## Acceptance gates

- A workspace can be created and restored without a display session.
- A workspace can be presented on a different endpoint without changing its identity.
- Structural mutations receive contiguous `workspace_seq` values, and a stale sequence is rejected.
- v1 geometry authority follows host receive order; `(lease_epoch, client_seq)` LWW is not used and cannot advance the sequencer.
- A structural mutation attempted while the host is unreachable is rejected with a typed error, not queued.
- A device disconnect marks observed state unavailable but leaves the desired state intact.
- A runtime failure does not delete application definitions or workspace metadata.
- A display session cannot write canonical workspace state.
- A browser endpoint cannot become the workspace authority.
- Resource references survive provider or device changes for local resources.
- A schema mismatch produces a typed error and preserves the last readable revision.
- Pairing and controller attachment do not grant workspace ownership.

## Options considered

| Option | Why not chosen |
| --- | --- |
| Device-centric model | Loses workspace independence; closing a device would close the workspace |
| One document per window | Cannot commit a workspace revision atomically or order cross-window mutations |
| Shell-owned workspace state | Makes the shell the authority and ties state to one platform |
| Provider-neutral workspace with a single-writer host sequencer | Chosen: explicit authority, atomic revisions and honest recovery |
| Multi-host merge in v1 | Requires synchronization and conflict resolution that belong to Release 4 |

## Out of scope

- Cross-device synchronization and conflict resolution.
- Multi-user workspace membership and roles.
- CRDTs across workspace state.
- Automatic live process migration.
- Cloud workspace hosting.

---

<!-- source: docs/adr/017-workspace-orchestration-and-runtime-providers.md -->

# ADR-017: Workspace orchestration and runtime providers

- **Status:** Accepted — orchestration contracts and provider qualification required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-03
- **Updated:** 2026-11-03 — peer review: provider health checks, circuit breaker and failover state machine
- **Updated:** 2026-11-03 — peer review round 3: orchestrator placed on `WorkspaceHost`; host-degraded behavior defined
- **Amended by:** ADR-020 (workspace host role and authority handoff)
- **Deciders:** Engineering lead, product owner
- **Scope:** WorkspaceOrchestrator, SessionCoordinator boundary, RuntimeRegistry, RuntimeProvider, placement and reconciliation
- **Supersedes:** None
- **Amends:** ADR-001, ADR-004, ADR-009, ADR-014, ADR-015
- **Related:** ADR-010, ADR-012, ADR-016, ADR-018, ADR-019

## Context

`SessionCoordinator` currently owns connection setup, display profile selection and runtime attachment. That was adequate when a session and a runtime were nearly the same thing.

The revised blueprint separates:

- the persistent workspace;
- the orchestration of devices, capabilities and execution placement;
- display sessions and controller attachment;
- runtime execution.

Without that separation, display connectivity becomes execution authority, and runtime choice becomes workspace identity.

## Decision

### 1. WorkspaceOrchestrator sits above SessionCoordinator

`WorkspaceOrchestrator` is responsible for:

- creating, opening, loading and saving workspaces;
- resolving participating devices and required capabilities;
- selecting runtime providers;
- deciding execution placement;
- coordinating application lifecycle;
- reconciliation after device or runtime failure;
- workspace-level policy, recovery and restoration.

`SessionCoordinator` is responsible for:

- creating and closing display sessions;
- attaching and detaching controllers;
- tracking session connectivity and heartbeats;
- coordinating input focus and presentation-session state;
- session-level recovery.

The orchestrator calls the session coordinator. The session coordinator is not authoritative for workspace state.

`WorkspaceOrchestrator` runs on the `WorkspaceHost` (ADR-020), alongside store commits and structural sequencing. When the host is unreachable, orchestration is unavailable: running runtimes and leased input continue on the display side, but structural placement and lifecycle mutations fail with a typed error rather than being queued.

### 2. The logical contracts are explicit

```text
WorkspaceOrchestrator
  openWorkspace(workspaceId)
  closeWorkspace(workspaceId)
  attachDevice(workspaceId, deviceId)
  detachDevice(workspaceId, deviceId)
  resolveCapabilities(workspaceId, requirements)
  placeApplication(workspaceId, instanceId)
  reconcileWorkspace(workspaceId)
```

```text
SessionCoordinator
  createSession(workspaceId, endpointId)
  attachController(sessionId, controllerId)
  detachController(sessionId, controllerId)
  closeSession(sessionId)
```

These are logical contracts, not a requirement for a microservice deployment. Components may initially run in one process.

### 3. Runtime providers are interchangeable

Every runtime implements a provider-neutral contract:

```text
RuntimeProvider
  id()
  capabilities()
  create(request)
  start(instanceId)
  suspend(instanceId)
  stop(instanceId)
  status(instanceId)
  execute(instanceId, request)
  destroy(instanceId)
```

Initial providers:

- native platform execution;
- Wanix;
- browser execution.

Future providers:

- remote Wanix, including a namespace imported over 9P/WebSocket;
- SSH-backed applications;
- RDP RAIL or Xpra-backed applications;
- hosted execution.

A remote Wanix provider may expose a namespace as execution, resources or both. The orchestrator records which role the provider fulfils; a mounted namespace does not become workspace authority or bypass capability leases.

Remote application protocols are advertised through AD-CAP and selected by the orchestrator. Do not hard-code an RDP or Xpra branch in the workspace model.

Runtime providers do not own workspace identity, discovery, pairing, workspace persistence, synchronization, capability authorization, controller arbitration or transport selection.

### 4. RuntimeRegistry resolves providers

- `RuntimeRegistry` tracks provider availability, versions and supported capabilities.
- `CapabilityResolver` resolves provider facts; `ProfileResolver` resolves display/runtime profile axes.
- Provider selection is deterministic and explained in diagnostics.
- Unsupported required providers or versions fail closed with a typed error.

### 5. Placement is explicit

Initial placement policy supports:

| Mode | Meaning |
| --- | --- |
| `local-preferred` | Use a local provider unless a requirement forces another |
| `device` | Place on an explicitly selected device |
| `runtime` | Place on an explicitly selected provider |
| `automatic` | Future constrained placement; not MVP |

Release 1 supports local-preferred and explicit placement. Distributed scheduling is not part of the MVP.

### 6. Reconciliation is deterministic and local first

The orchestrator loop:

1. Load desired state.
2. Discover devices and runtime providers.
3. Read observed application, capability and runtime state.
4. Compare desired and observed state.
5. Determine required actions.
6. Apply only authorized actions.
7. Record resulting state.
8. Retry transient failures with bounded backoff.
9. Preserve unresolved state for later recovery.

The first implementation is local and deterministic. A distributed scheduler is out of scope.

### 6.1 Provider health, circuit breaking and failover

Mid-session loss of an SSH or LAN provider must be handled by an explicit state machine, not by retry storms or silent reruns.

| State | Enter when | Behavior |
| --- | --- | --- |
| `HEALTHY` | Health check succeeds | Serve requests; record latency |
| `DEGRADED` | One failed check or heartbeat late | Continue serving, increase check frequency, surface a warning |
| `OPEN` | Failure threshold reached (for example 3 consecutive failures) | Stop routing new work; fail fast with a typed error; do not restart the workload automatically |
| `HALF_OPEN` | Cooldown elapsed | Allow a single probe request; success returns to `HEALTHY`, failure returns to `OPEN` |

- Health checks are bounded, timed out and never block input or control traffic.
- Retries are bounded with exponential backoff and jitter; there is no unbounded retry loop.
- A workload whose provider is `OPEN` is marked `unavailable` or `failed`; the desired state is preserved.
- Warm-standby providers may be promoted only when placement policy allows it and the application can resume without data loss.
- Recovery is a reconciliation outcome and must not rewrite the workspace manifest.
- Circuit-breaker transitions and provider loss are recorded in diagnostics and audit.

### 7. Session lifecycle cannot implicitly start execution

- Creating a display session does not place or start an application.
- Connecting a controller does not grant capability access.
- A runtime starting does not change workspace identity.
- Closing a display session does not stop unrelated workloads.
- Stopping a runtime does not delete the application definition.

## Consequences

### Positive

- Runtime replacement becomes possible.
- Orchestration is not coupled to Wanix or a display session.
- Workspace lifecycle is independent of display lifecycle.
- Distributed execution can be introduced incrementally.
- Placement and failure behavior become testable.

### Negative

- Adds a coordination abstraction above the existing session code.
- Requires explicit runtime, application and reconciliation contracts.
- Provider compatibility and capability negotiation add complexity.
- Initial local reconciliation must not be mistaken for a distributed scheduler.

## Acceptance gates

- A workspace can open, reconcile and close without a display session.
- `SessionCoordinator` can create and close a session without creating a workspace.
- The orchestrator selects a provider through `RuntimeRegistry`, not a Wanix-specific branch.
- Native execution works without Wanix.
- A runtime failure leaves desired application state intact and reports observed failure.
- Orchestration runs on the `WorkspaceHost`; when it is unreachable, structural placement and lifecycle mutations fail with a typed error instead of queueing.
- Provider loss follows the `HEALTHY → DEGRADED → OPEN → HALF_OPEN` circuit-breaker table with bounded backoff; no unbounded retry or silent rerun occurs.
- Display reconnect does not restart unrelated runtimes.
- Placement is deterministic for the supported modes and explained in diagnostics.
- Provider version or capability mismatch fails closed.
- A remote namespace import is scoped to its provider role and cannot mutate workspace authority.
- Remote application providers are selected through AD-CAP descriptors, not protocol-specific branches.

## Options considered

| Option | Why not chosen |
| --- | --- |
| Shell owns orchestration | Makes the shell the authority and couples reconciliation to one UI |
| Coordinator owns runtimes | Turns the control-plane coordinator into a data-plane authority |
| Per-provider ad hoc placement | Duplicates policy and produces inconsistent failure reporting |
| Host-local orchestrator with provider adapters | Chosen: one policy, typed provider differences and observed state that cannot rewrite desired state |
| Cloud scheduler | Adds a dependency and an availability requirement the local-first product rejects |

## Out of scope

- A general-purpose distributed scheduler.
- Automatic cross-device workload migration.
- Cloud execution providers.
- Multi-user placement policy.
- Microservice decomposition.

---

<!-- source: docs/adr/018-native-device-agents-and-capability-host-abi.md -->

# ADR-018: Native device agents and capability host ABI

- **Status:** Accepted — platform agent and capability ABI gates required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-03
- **Updated:** 2026-11-03 — peer review: WASI 0.2 Component Model WIT host ABI
- **Updated:** 2026-11-03 — peer review round 3: cross-runtime is a gate; WASI 0.3 `stream<T>`; `forkpty()` macOS only; no display frame submission
- **Updated:** 2026-11-10 — WIT package `airdesk:host-abi@0.2.0`, contract fixture and `protocol/abi/check.sh` landed; a separate 0.3 package and conformance manifest were added; per-runtime conformance remains pending
- **Deciders:** Engineering lead, security owner
- **Scope:** DeviceAgent contract, native adapters, capability descriptors, leases, host ABI, platform permissions
- **Supersedes:** None
- **Amends:** ADR-004, ADR-012, ADR-014
- **Related:** ADR-010, ADR-011, ADR-013, ADR-016, ADR-017

## Context

AirDesk targets heterogeneous devices with different platform permissions, process models, background limits and hardware access. Requiring Wanix on every device would make the fabric depend on one runtime and would not expose native platform functionality safely.

The blueprint makes native agents the integration boundary: devices contribute capabilities, and runtimes access those capabilities only through authorized adapters.

## Decision

### 1. Every participating platform has a native agent

A native agent exposes device functionality through a stable host interface. It is responsible for:

- device identity;
- capability advertisement;
- camera, microphone, filesystem, sensor and input permissions;
- native process and application integration;
- notifications;
- display integration;
- network and background constraints;
- health and lifecycle events.

Wanix does not replace the native agent.

### 2. DeviceAgent contract

```text
DeviceAgent
  identity()
  capabilities()
  requestCapability(cap_uri, request)
  releaseCapability(leaseId)
  subscribe(eventType, handler)
  health()
```

Each platform implements the contract with its own native APIs. The contract is logical; it does not require an RPC boundary between components in the same process.

### 3. Capability descriptors are sufficient for safe placement

```text
CapabilityDescriptor
  id, providerDeviceId
  type, version
  availability: available | busy | restricted | unavailable
  constraints
  permissions[]
  transport[]
  executionModel
  lifecycle
```

Initial capability namespaces include camera, audio input, pointer, keyboard, display output, file storage, database storage, native compute, WASI compute and location.

Advertisement is not permission. The orchestrator resolves a capability only after authorization and availability checks.

### 4. Access uses revocable leases

A capability lease contains:

- lease ID;
- device and `cap_uri`;
- workspace, application and requester IDs;
- granted operations;
- scope and constraints;
- issue and expiry times;
- revocation state;
- audit identifier.

Leases are time-bounded, scoped and revocable. Indefinite implicit access to device resources is prohibited.

### 5. Runtimes use a capability host ABI

- Wanix and other runtime providers access host functionality only through an explicit host adapter.
- The adapter enforces capability grants and platform permissions.
- The host adapter must not expose unrestricted filesystem, process or device access.
- On Wanix, map the ABI onto its existing file-service and host-exported-device boundary (`#web`, exported devices and scoped namespace binds) rather than adding a parallel unrestricted host bridge.
- A namespace import grants only what the namespace exposes; the ABI still checks workspace, application, lease and platform policy.
- The ABI is versioned independently of the runtime, namespace layout and ADFP wire versions.
- Unsupported host operations fail closed with a typed error.

### 5.1 Host ABI uses the WASI 0.2 Component Model

The host ABI is a **WASI 0.2 Component Model** contract expressed in WIT, not a custom C FFI or ad-hoc JSON plugin ABI. It imports `wasi:io/streams@0.2.0` and is consumed by native runtime worlds that may also import `wasi:filesystem/types@0.2.0` and `wasi:cli/run@0.2.0`, plus the AirDesk package `airdesk:host-abi@0.2.0`.

Cross-runtime portability is a **qualification gate, not a property**. A component is not assumed to run identically in Wanix and in the native Rust/Swift agent merely because both implement the same WIT. Each runtime must pass the `airdesk:host-abi` conformance suite for the interfaces it claims; until it does, a component is admitted per runtime and the manifest names the qualified runtime target.

WASI 0.3 changes the stream model: `wasi:io` is removed and its streams are re-expressed as component-model `stream<T>` / `future<T>`. The 0.2 interfaces above remain the baseline. When the native agent moves to 0.3, the ABI re-expresses `stdin`/`stdout`/`read-stream`/`write-stream` in terms of `stream<T>` rather than importing `wasi:io`; a mixed 0.2/0.3 deployment is a qualification failure, not a silent adapter.

| WIT interface | Bound protocol | Capability URI | Host resources | Enforcement |
| --- | --- | --- | --- | --- |
| `airdesk:host-abi/vfs-service` | AD-RESOURCE | `airdesk://fs/<mount_id>/<mode>` | `node { stat, open-at, read-stream, write-stream, readdir }`, `mount-capability(token) -> result<node, abi-error>` | Path canonicalization (`O_NOFOLLOW`, no `..` escape) matching Wanix VFS bind semantics |
| `airdesk:host-abi/pty-service` | AD-RUNTIME | `airdesk://pty/<profile_id>` | `pty-session { stdin, stdout, resize, kill, wait }`, `spawn(cmd, args, cols, rows)` | 256 KiB credit window bridging `SSHPTYSession` or a local PTY. `forkpty()` is available on the macOS agent only; the iOS agent uses its platform PTY/`posix_spawn` path |

The host ABI does **not** expose display frame submission. ADR-001 keeps rendering and frame ownership inside the display session; a host ABI `submit-frame` would create a second, unaudited presentation path and bypass ADR-005/ADR-014 `OriginPolicy`. Display input subscription and presentation state belong to the display-session interfaces, not to the native capability host.

- The WIT world declares the WASI 0.2 world/version explicitly; an unsupported world fails closed at placement.
- Each runtime's WIT support is recorded as a qualification result, and the manifest pins the qualified runtime target.
- WASI 0.3 async streams (`stream<T>`/`future<T>`, no `wasi:io`) are a forward-compatible target, not the baseline.
- Capability tokens are `COSE_Sign1` per ADR-012 and are validated at every host call, not only at mount.
- The ABI never exposes unrestricted filesystem, process, socket or device access.
- Traps, aborts and typed `abi-error` results are mapped to ADFP errors without leaking host paths or secrets.

### 6. Native execution remains first-class

- A device can be useful without running Wanix.
- Native applications, hardware acceleration and platform APIs are valid execution paths.
- A runtime provider may be unavailable on a platform without making the device unusable.
- Device agents must not assume that every workload runs in a browser or WASM sandbox.

### 7. Platform security remains authoritative

- iOS, Android, macOS, Windows and browser permission models remain in force.
- AirDesk grants do not override operating-system permission denial.
- A capability can be advertised but restricted by the platform.
- Revocation invalidates AirDesk leases but does not bypass platform revocation.

### 8. Device trust is not workspace membership

Pairing establishes device trust. It does not:

- grant workspace ownership;
- make the device a collaborator;
- grant all capabilities;
- authorize arbitrary input injection.

Those are separate authorization decisions.

## Consequences

### Positive

- Native functionality remains accessible.
- Wanix is optional on devices.
- Platform-specific restrictions remain enforceable.
- The fabric can support heterogeneous endpoints.
- Capability access is auditable and revocable.

### Negative

- Requires platform-specific agent implementations.
- Requires capability compatibility and versioning.
- Requires careful permission, lease and lifecycle management.
- A host ABI adds a security-sensitive boundary.

## Acceptance gates

- A device can expose and authorize a capability through a native agent.
- A capability request can be leased, used, expired and revoked.
- Wanix can access an approved host capability through the `airdesk:host-abi@0.2.0` WIT contract.
- Wanix and the native Rust/Swift agent each pass the `airdesk:host-abi` conformance suite for the interfaces they claim; cross-runtime equivalence is demonstrated per interface, not assumed from one WIT definition.
- A WASI 0.3 world is rejected unless the agent implements `stream<T>`/`future<T>`; no `wasi:io` import is silently shimmed.
- The host ABI exposes no display frame submission path.
- Wanix cannot bypass the host ABI to obtain unrestricted host access; every host call revalidates its lease.
- A device can run native workloads without Wanix installed.
- Platform permission denial is reported truthfully and cannot be overridden by an AirDesk grant.
- Pairing alone does not grant workspace ownership or optional capabilities.
- Device and capability schemas are versioned and fail closed on unsupported required versions.

## Options considered

| Option | Why not chosen |
| --- | --- |
| Custom C FFI | Memory-unsafe across Swift/Rust and per-platform drift |
| Ad-hoc JSON plugin ABI | No typed resources, streams or capability errors |
| Embed a whole Wanix runtime per capability | Heavy and does not fit native-only devices |
| WIT Component Model host ABI with per-runtime qualification | Chosen: typed, versioned, language-neutral, and explicit about what each runtime must prove |

---

<!-- source: docs/adr/019-application-model-and-lifecycle.md -->

# ADR-019: Application model and lifecycle

- **Status:** Accepted — manifest and lifecycle gates required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-03
- **Updated:** 2026-11-03 — peer review: manifest schema and sandboxed lifecycle transitions with quotas
- **Updated:** 2026-11-03 — peer review round 3: lifecycle maps to `observedState`; presentation attribute; cooperative checkpoints; quota enforcement matrix
- **Deciders:** Product owner, engineering lead
- **Scope:** Application manifests, instances, desired/observed state, runtime requirements, lifecycle, remote applications
- **Supersedes:** None
- **Amends:** ADR-001, ADR-007
- **Related:** ADR-004, ADR-010, ADR-012, ADR-016, ADR-017, ADR-018

## Context

Applications currently exist as desktop shell entries and runtime-specific integrations. Their identity depends on whether they are built-in, Wanix-backed or terminal-backed. That prevents runtime replacement, placement and a consistent shell presentation.

The blueprint makes applications first-class workspace entities with provider-neutral manifests and lifecycle semantics.

## Decision

### 1. Application identity is provider-neutral

An application manifest describes:

```text
AirDeskApplicationManifest
  id, version, name
  entrypoint
  runtimeTargets[]
  requiredCapabilities[]
  presentation
  permissions[]
  lifecycle
```

```text
RuntimeTarget
  provider: native | wanix | browser | remote
  world: wasip1 | wasi-cli@0.2 | wasi-http@0.2 | wasi-filesystem@0.2 | wasi-sockets@0.2 | wasi-cli@0.3 | ...
```

Release 1 qualification is explicit: `provider: wanix` targets `wasip1`; `provider: native` targets `wasi-cli@0.2` (with `wasi-cli@0.3` as a later qualified option). A target whose `(provider, world)` pair is not qualified is unsupported and is not placed.

An application may be:

- native;
- web;
- Wanix/WASI;
- remote;
- built into AirDesk.

WASI applications pin a Component Model world and version. A bare `wasi` target is not sufficient. Preview 1 targets are an explicit compatibility target, not an alias for a 0.2 world. WASIX is a named vendor target, not a fallback.

The manifest does not name a specific device or runtime instance.

### 2. Instances have desired and observed state

```text
ApplicationInstanceDefinition
  id, applicationId
  desiredState: running | stopped | suspended
  placement
  configuration
```

```text
ApplicationInstanceStatus
  instanceId
  observedState: starting | running | suspended | stopped | failed | unavailable
  runtimeProviderId
  runtimeInstanceId
  deviceId
  lastHeartbeat
  lastError
```

Desired state belongs to the workspace manifest. Observed state belongs to the orchestrator's runtime view. They must not be merged.

### 3. Lifecycle is standardized

```text
installed -> available -> starting -> running -> suspended -> stopped
                                      \-> failed
                                      \-> unavailable
```

- `unavailable` means no provider or device can currently realize the instance.
- `failed` means a provider attempted realization and reported an error.
- A failed or unavailable instance remains in the workspace with its definition.
- Recovery is a reconciliation outcome, not a manifest rewrite.

### 3.1 Sandbox lifecycle and quotas

The orchestrator drives a deterministic lifecycle for sandboxed (Wanix/Worker/iframe) applications:

```text
RESOLVED
  -> MOUNTING_CAPABILITIES
  -> ACTIVE
  -> SUSPENDED_CHECKPOINTED
  -> TERMINATED
```

- `RESOLVED`: manifest verified, runtime target and world resolved, no resources yet.
- `MOUNTING_CAPABILITIES`: capability leases issued and validated; failure here returns to `TERMINATED` with a typed error and no partial mount.
- `ACTIVE`: running and eligible for presentation; input is delivered only when the presentation attribute is `foreground`.
- `SUSPENDED_CHECKPOINTED`: execution stopped after an app-cooperative checkpoint; resuming must not duplicate side effects.
- `TERMINATED`: all capability handles, workers, streams and leases are revoked deterministically.

**Foreground/background is not a lifecycle state.** It is a presentation attribute (`presentation: foreground | background`) owned by the display session. `ACTIVE_FOREGROUND → ACTIVE_BACKGROUND` changes only that attribute; `observedState` remains `running`. Input is withheld in the background.

Mapping to the workspace `observedState` (section 2):

| Sandbox state | `observedState` |
| --- | --- |
| `RESOLVED`, `MOUNTING_CAPABILITIES` | `starting` |
| `ACTIVE` | `running` (with `presentation` attribute) |
| `SUSPENDED_CHECKPOINTED` | `suspended` |
| `TERMINATED` | `stopped` |
| mount/placement error | `failed` or `unavailable` with a typed reason |

Rules:

- Every transition is explicit and observable; the shell never infers lifecycle from DOM or process state.
- `SUSPENDED_CHECKPOINTED` is **app-cooperative**. The application must implement the checkpoint/restore contract in its runtime ABI. The orchestrator does not take process snapshots, does not capture JS heap or Web Worker state, and does not claim `SUSPENDED_CHECKPOINTED` for an application that cannot checkpoint. Such an application is `TERMINATED` (or left `ACTIVE` if it cannot be stopped safely) and restored from its declared durable state.
- Per-application quotas bound worker count, memory, CPU time, open handles, stream buffers and persisted bytes.
- Exceeding a quota moves the application to `failed` with a typed error; it does not silently degrade the workspace.
- Termination revokes capability handles before releasing resources, and is idempotent.
- A background application cannot request new capabilities without returning to the foreground authorization path.

### 3.2 Quotas are enforced only where the provider can enforce them

Quotas are not a wish list. The manifest declares `quotas`, and each provider declares which dimensions it can actually enforce:

| Provider | Workers | Memory | CPU time | Handles/streams | Persisted bytes |
| --- | --- | --- | --- | --- | --- |
| Wanix / Worker | Yes (worker count) | Yes (WASM linear-memory cap) | Yes (instruction/time budget) | Yes | Best effort (OPFS quota) |
| Native agent | Yes (process/session count) | Yes (`rlimit`/cgroup) | Yes (CPU shares or wall clock) | Yes | Yes (volume quota) |
| WKWebView iframe | Yes (declared) | No | No | Partial (message/stream count) | Best effort (WebKit quota) |
| Remote application | Provider-reported | Provider-reported | Provider-reported | Provider-reported | Provider-reported |

Placement is **fail closed**: if a manifest requires a quota dimension the candidate provider cannot enforce, the orchestrator does not place the instance. It reports `unavailable` with `QuotaUnenforceable` and the missing dimensions. A provider must never accept a placement and silently ignore a quota dimension. Remote providers must return a signed or attested enforcement statement; absent one, the instance is treated as unable to enforce.

The manifest carries the quota and schema fields required by this machine:

```text
AirDeskApplicationManifest
  schemaVersion
  id, version, name
  entrypoint
  runtimeTargets[]        -> provider, world@version, architectures[]
  requiredCapabilities[]  -> cap_uri@version, scope
  presentation
  permissions[]
  quotas                  -> workers, memoryBytes, cpuMillis, handles, persistedBytes
  quotaEnforcement[]      -> required dimensions the provider must be able to enforce
  lifecycle
```

### 4. The shell uses a common application abstraction

The AirDesk Shell presents applications through a provider-neutral interface:

- application identity and icon;
- window and presentation metadata;
- lifecycle actions (open, focus, suspend, stop, restore);
- capability request prompts;
- error and unavailable states.

The shell must not depend on Wanix internals, runtime-specific DOM or a provider-specific process model.

### 5. Runtime requirements are declarative

- An application declares runtime requirements and required capabilities.
- The orchestrator selects a compatible provider and placement.
- An application that cannot be placed remains `unavailable`; it must not be silently run on an incompatible provider.
- Capability requirements are authorized separately from runtime availability.

### 6. Remote applications use the same model

Remote applications are provider adapters, not a separate workspace model.

- RDP RAIL, Xpra, SSH-backed terminals and similar integrations implement presentation/execution adapters.
- Remote application protocols are advertised through AD-CAP; the orchestrator selects a compatible provider.
- Remote window/session persistence is reported truthfully. Prefer Xpra-style reattach, where the application survives client disconnect.
- Remote application windows use the same window and lifecycle abstractions.
- Remote execution is explicit, not an implicit consequence of display connectivity.
- Remote application support is post-MVP.

### 7. Application data and resources are references

- Application instance data is referenced through workspace resource references.
- An application definition does not embed a device-local absolute path as its only identity.
- Resource access policy is separate from runtime placement.
- Uninstalling or stopping an application does not silently delete referenced resources.

## Consequences

### Positive

- Applications can move between compatible providers later.
- The shell is less runtime-specific.
- Remote applications can integrate without changing workspace identity.
- Desired and observed state have clear ownership.
- Runtime failure can be reported without losing application definitions.

### Negative

- Requires application packaging and compatibility rules.
- Requires a stable lifecycle and error contract.
- Adds manifest and migration work.
- Some current built-in applications need adapter shims before they fit the model.

## Acceptance gates

- An application manifest validates without naming a device or runtime instance.
- The orchestrator can place an instance on a compatible provider.
- Observed state transitions do not rewrite desired state.
- A provider failure leaves the application definition intact and reports `failed` or `unavailable`.
- The shell uses the provider-neutral application/window abstraction.
- Required capabilities are authorized separately from runtime availability.
- An incompatible provider fails closed rather than silently substituting.
- Sandboxed applications traverse the explicit `RESOLVED → MOUNTING_CAPABILITIES → ACTIVE ↔ SUSPENDED_CHECKPOINTED → TERMINATED` lifecycle, and that state maps deterministically to `observedState`.
- Foreground/background changes the `presentation` attribute without changing `observedState`, and background input is withheld.
- `SUSPENDED_CHECKPOINTED` is entered only after an app-cooperative checkpoint; no process or heap snapshot is claimed.
- Per-application quotas are enforced only on providers whose enforcement matrix covers the required dimensions; exceeding one produces `failed` with a typed error and no silent degradation.
- A placement whose required quota dimension is unenforceable fails closed with `QuotaUnenforceable`.
- A WASI application declares a world and version; unsupported worlds or versions fail closed.
- Remote application adapters do not change the workspace identity model.
- Remote application protocol selection comes from AD-CAP facts, not a hard-coded workspace branch.

## Options considered

| Option | Why not chosen |
| --- | --- |
| Shell-specific application registry | Not provider-neutral; every new runtime would edit the shell |
| Treat foreground/background as lifecycle states | Conflates presentation with process state and makes recovery ambiguous |
| OS process snapshots for suspend/resume | Not available in iOS sandboxes or Web Workers, and would claim state the runtime cannot guarantee |
| Desired/observed state plus app-cooperative checkpoints | Chosen: providers can tell the truth, and unsupported checkpoints fail explicitly |
| Enforce every quota on every provider | Some providers cannot enforce memory or CPU; pretending otherwise hides overcommit |

## Out of scope

- An app store or distribution marketplace.
- Arbitrary live process migration.
- Cross-device application data synchronization.
- Multi-user application permissions.
- Third-party application sandbox certification.

---

<!-- source: docs/adr/020-workspace-host-role-and-authority-handoff.md -->

# ADR-020: Workspace host role, duty split and authority handoff

- **Status:** Accepted — local host-role, handoff and degraded-mode gates pass; distributed transfer and lease gates pending (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-03
- **Deciders:** Product owner, engineering lead, security owner
- **Scope:** Where workspace authority runs, which duties it carries, what happens when it is unreachable, how it moves between devices
- **Supersedes:** None
- **Amends:** ADR-009, ADR-012, ADR-015, ADR-016, ADR-017
- **Related:** ADR-004, ADR-010, ADR-011, ADR-013, ADR-014, ADR-018, ADR-019
- **Counter reference:** `docs/architecture/identifiers-and-counters.md`

## Context

ADR-016 makes the workspace independent of devices, runtimes and display sessions, and says Release 1 uses "a single local authority". Later amendments hand that authority more work without saying where it runs:

| Duty | Stated in | Phrase used |
| --- | --- | --- |
| Single-writer store commit | ADR-009 §6 | "one writer per workspace revision" |
| Structural sequencing (`workspace_seq`) | ADR-016 §7.1 | "workspace host … Single-Writer Sequencer" |
| Lease arbitration (`lease_epoch`) | ADR-015 §4.1, `device-fabric.md` | "the workspace authority maintains … `lease_epoch`" |
| Grant issuance | ADR-012 §4, `device-fabric.md` | "local workspace authorization service" / "workspace authority issues … tokens" |
| Orchestration and reconciliation | ADR-017 | `WorkspaceOrchestrator` |

Three questions are unanswered in the headline scenario (iPhone as controller, desktop browser as display):

1. **Which device is the host?** The browser is excluded (ADR-014 §2). ADR-011 §7 and ADR-014 say an iOS app cannot be an always-on listener. `deployment-topologies.md` Topology 2 says "workspace/orchestrator (host device)" without naming it.
2. **What happens when the host is unreachable?** ADR-016 gates say a device disconnect leaves desired state intact, but not what the display may still do.
3. **How does authority move?** ADR-016 §2 says a workspace "may be opened on a different endpoint", while ADR-009 §11 puts cross-device resume out of scope. Moving authority needs a rule that does not depend on synchronization.

Two of the duties above also have different latency and availability needs. Input lease arbitration sits on the 50 ms pointer path (ADR-005). Structural sequencing does not. Putting both on one possibly suspended device is the wrong coupling.

## Decision

### 1. Define the `WorkspaceHost` role narrowly

`WorkspaceHost` is a logical role held by exactly one device per workspace at a time. It carries three duties:

- **Store writer:** the only process that commits manifest revisions (ADR-009 §6).
- **Structural sequencer:** assigns `workspace_seq` (ADR-016 §7.1).
- **Orchestrator:** runs `WorkspaceOrchestrator` reconciliation (ADR-017).

It does **not** carry lease arbitration or grant issuance (sections 2 and 3).

The role is identified by `host_epoch: uint64`, stored in the manifest `recovery` block. Peers reject structural messages whose `host_epoch` is lower than the highest value they have seen.

### 2. Lease arbitration belongs to the display session, not the host

`lease_epoch` (ADR-015) is session-scoped state owned by the `SessionCoordinator` co-located with the display sink (the local host agent in the browser topology, the native external-display scene otherwise).

- Arbitration needs no round trip to the workspace host, so a suspended phone cannot stall input.
- `lease_epoch` is never persisted in the manifest and resets with a new display-session `generation`. Frames are bound to the generation by the authenticated connection (see `identifiers-and-counters.md`).
- The workspace host learns of lease changes only as presentation metadata. It does not arbitrate them.

This replaces the "workspace authority arbitrates input" wording in `device-fabric.md` and ADR-015 §4.1.

### 3. Grant issuance belongs to the approving device

Per ADR-012 §4, root grants for a capability are issued by the **provider device's** user approval or by the workspace owner key, never by the requester and never by the coordinator. The workspace host may sign delegated hops (ADR-012 §4.2 depth ≤ 3) but holds no root authority over another device's capabilities. A host change does not change who can approve a capability.

### 4. Default placement

| Scenario | Default `WorkspaceHost` |
| --- | --- |
| Single native device (Release 1) | That device |
| Phone controller plus browser display (Release 2/3) | The device holding the canonical native store, normally the phone or tablet |
| User has moved the workspace | The device named by the last completed handoff |

The browser and its local host agent are display and optional runtime hosts. They become `WorkspaceHost` only through an explicit handoff (section 6) to a native agent. A browser profile is never a valid target, because its storage is evictable (ADR-009 §11).

### 5. Host-degraded mode is a normal state

When the host is unreachable (iOS suspension, network loss, app exit) a display session enters `host-degraded`:

- Already-running runtimes on the display-side agent keep running and presenting. Their observed state stays local.
- Input continues under existing leases and unexpired capability tokens.
- Structural mutations (open or close window, change application definition, change placement) are **rejected with a typed error**. They are not queued, because queued writes would become a second writer.
- Layout geometry changes are held as session-local presentation state and are offered to the host on reconnect as ordinary mutations, subject to `workspace_seq` checks.
- No new grants are issued by the host. Existing tokens expire normally.
- The UI states that the workspace host is unavailable and shows which device it is.

On reconnect the host runs reconciliation (ADR-017 §6). Nothing in degraded mode rewrites desired state.

### 6. Handoff is explicit, user-initiated and fenced

Automatic leader election is out of scope. A handoff from host A to native agent B proceeds as:

1. **Quiesce:** A stops accepting structural mutations.
2. **Final checkpoint:** A commits revision *R* with `workspace_seq = N` and records `host_epoch = H`.
3. **Transfer:** A sends manifest, journal snapshot and integrity hash to B over a device-authenticated channel (ADR-011), under a lease for `workspace.host.transfer` approved by the user.
4. **Stage:** B verifies schema, integrity and `workspace_seq = N`, and holds the import in `staged`. B is not yet host.
5. **Activate:** A sends `activate(H+1)`. B commits with expected revision *R*, sets `host_epoch = H+1`, and becomes host.
6. **Retire:** A marks its copy `handed-off` (read-only backup, not authority).

If steps 3–5 fail or time out, A resumes as host at `H`. No epoch change occurs and B discards the staged import.

**Force takeover** (A is lost): the user may promote B from its last staged or backup copy. B sets `host_epoch = H+1`, reports the last known `workspace_seq` and states that later mutations are lost. If A returns, it observes a higher `host_epoch`, demotes itself to read-only and shows the divergence. No automatic merge occurs.

### 7. Resource locality does not move with authority

`ResourceReference` entries keep their `providerId`. A handoff moves the manifest, not the data. A `runtime-volume` backed by browser OPFS carries `persistence: evictable` and is excluded from zero-loss claims (ADR-009 §5). After a handoff, references whose provider is unreachable become `unavailable` (ADR-016 §5), not rewritten.

### 8. iOS availability is stated, not hidden

A phone holding the host role is expected to be suspended. `host-degraded` is the designed response, not a failure. Release documentation must not promise that a phone-hosted workspace stays mutable while the app is suspended. A user who needs an always-available host moves the workspace to a native desktop agent (ADR-018).

## Consequences

### Positive

- One answer to "where is the authority" for each duty.
- Input arbitration no longer depends on a device iOS may suspend.
- Single-writer semantics hold across devices without synchronization.
- Failure behavior (degraded mode, force takeover) is specified and testable.

### Negative

- Adds `host_epoch` and a handoff protocol to the manifest and AD-WS.
- The phone-controller scenario shows a read-only display whenever the phone is suspended.
- Force takeover can lose mutations, and the UI must say so.
- Two arbiters (host for structure, session coordinator for input) must be kept distinct in code and docs.

## Options considered

| Option | Why not chosen |
| --- | --- |
| Single "workspace authority" for all duties | Couples 50 ms input arbitration to a device that may be suspended |
| Coordinator as host | Violates ADR-014 §4 and ADR-016 §7 |
| Browser or display machine always hosts | Violates workspace independence; browser storage is evictable |
| Automatic leader election (Raft or similar) | A distributed-consensus scheduler is a stated non-goal; two to three personal devices do not justify it |
| Queue structural writes while degraded | Creates a second writer; conflicts with ADR-009 §6 |

## Acceptance gates

- Exactly one device accepts structural mutations for a workspace at any time; a stale `host_epoch` is rejected by peers.
- A suspended or disconnected host puts display sessions into `host-degraded`: structural writes fail with a typed error, running runtimes and leased input continue.
- A completed handoff changes `host_epoch` once, preserves `workspace_seq` continuity and leaves the old host read-only.
- An interrupted handoff leaves the original host authoritative with no epoch change.
- Force takeover reports the last known `workspace_seq`, and a returning old host demotes itself.
- Lease arbitration works with the workspace host offline.
- A browser profile cannot be the target of a handoff.
- Root capability grants are never issued by the requester, the coordinator or a display endpoint.

## Out of scope

- Automatic host election or failover.
- Multiple simultaneous hosts for one workspace.
- Synchronization and merge across hosts (ADR-009, Release 4).
- Collaborative membership (Release 5).

---

<!-- source: docs/adr/021-iroh-native-transport.md -->

# ADR-021: Iroh native transport adoption

- **Status:** Accepted — native data-plane implementation in progress
- **Date:** 2026-11-06
- **Deciders:** Engineering lead, transport owner
- **Scope:** Native peer transport, relay policy, browser path, identity storage, Swift SDK integration
- **Supersedes:** None
- **Amends:** ADR-013 native transport sequencing; ADR-003 dependency admission for `iroh-ffi`
- **Related:** ADR-001, ADR-003, ADR-004, ADR-008, ADR-010, ADR-011, ADR-012, ADR-013, ADR-014

## Context

User direction on 2026-11-06 adopts Iroh for the native peer data plane. The Rust T4 probe established loopback and two-host Iroh/QUIC operation, including a forced relay-only run. Iroh now publishes an official Swift SDK, `iroh-ffi` `v1.2.0`, with an `IrohLib` module and a prebuilt XCFramework.

The product still needs a browser endpoint, and the existing WebSocket path remains the browser baseline. Relay behavior is the main architectural risk: Iroh normally uses a home relay for coordination and fallback, while AirDesk requires an explicit, authorized relay policy rather than a hidden public dependency.

## Decision

### 1. Native data plane

Use Iroh as the native peer data plane for direct device-to-device transport. ADFP semantics remain transport-neutral and do not depend on Iroh types.

### 2. Swift SDK

Use the official `IrohLib` package from `https://github.com/n0-computer/iroh-ffi`, pinned to `1.2.0`, with iOS 17.5 as the minimum deployment target. Do not vendor a separately built Rust XCFramework unless the official package fails a qualification gate.

### 3. Identity

Store the endpoint secret key in the iOS Keychain with `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`. The endpoint identity is transport identity, not user identity, workspace ownership or a capability grant. Pairing and authorization remain governed by ADR-011 and ADR-012.

### 4. Pairing and addressing

Use the Iroh endpoint ticket as the reachability payload for pairing. A ticket is not a trust credential. A peer must still complete AirDesk pairing and capability authorization before control or data traffic is accepted.

### 5. Relay policy

The default development and test policy is `directOnly` using `presetMinimal()` with `RelayMode.disabled()`.

Production relay support must be explicit and self-hosted:

- relay URLs must be provided as HTTPS URLs;
- the public n0 relay must not be a product default;
- an empty or malformed relay configuration fails closed;
- the selected path and its direct/relay state must be visible in diagnostics;
- no public relay or hidden discovery service may be enabled implicitly.

### 6. Wire mapping

- ALPN: `airdesk/fabric/1`.
- Reliable ADFP channels (control, input edges, runtime, resource, display) use one bidirectional stream per frame with a 1-byte channel identifier, a 4-byte big-endian payload length and the payload. The reliable payload limit is 1 MiB.
- Movement uses an unreliable datagram containing exactly the 16-byte `PackedMovementFrame`; movement is never sent on a reliable stream.
- Channel semantics remain those in `docs/protocols/transport-mapping.md`.

### 7. Browser path

The browser endpoint continues to use WebSocket under ADR-014. This ADR does not add Iroh to the browser. WebTransport and WebRTC qualification remain separate gates.

## Consequences

- iOS 17.5 becomes the minimum deployment target for the app.
- The app embeds `IrohLib` and explicitly links `Network`; the package supplies its remaining system dependencies.
- Direct-only mode works without relays but can fail when no direct address is reachable.
- Self-hosted relay operation and automatic direct-to-relay behavior still require labeled network evidence.
- Physical-device, direct-underlay and self-hosted-relay qualification remain open.
- The R6 decision still decides the broader fabric architecture, but it no longer gates implementation of the Iroh transport adapter.

## Validation

The initial integration is accepted when:

1. the app builds and unit tests pass on the Mac iOS simulator;
2. a loopback test exchanges reliable control/runtime frames and movement datagrams;
3. malformed channels, oversized frames, invalid movement payloads and invalid relay URLs fail closed;
4. diagnostics expose endpoint identity, ticket, path state and relay policy;
5. the second-device harness and existing SSH paths remain unaffected.

Adapter and app-integration validation passed on 2026-11-06 with Xcode 16.4 on the Intel Mac mini:

- `xcodebuild build-for-testing` succeeded for iPhone 16 Pro iOS 18.6 simulator with `ENABLE_ON_DEMAND_RESOURCES=NO`;
- `IrohFabricTransportTests` passed 3/3, covering frame validation, fail-closed relay policy, reliable control/runtime frames, movement datagrams, tickets and diagnostics;
- `IrohFabricInputCodecTests` passed 5/5, covering movement datagrams, reliable edges, control frames and invalid payloads;
- `IrohFabricPeerTests` passed 1/1, covering peer start, ticket connect, path diagnostics and live reliable/datagram delivery;
- `SessionRuntimeRoutingTests` passed 6/6, including Iroh forwarding and fallback to the local endpoint;
- `SessionCoordinatorLeaseTests/testFabricPeerRequiresLeaseAndForwardsValidatedInput` passed, covering explicit remote lease grant, session/generation rebinding, reliable input, movement rebinding and control reclamation;
- the full `AirDeskTests` suite ran 256 tests with 255 passes, 1 skip and 0 failures.

App wiring (`XPORT-05`) is complete. Physical-device pairing, direct-underlay and self-hosted-relay qualification remain open; the browser path and production release sequencing remain unchanged.

P1-09 rechecked availability on 2026-11-12: the newest `iroh-ffi` release/tag is `v1.2.0` and Maven Central's newest `iroh-android` is `1.2.0`; no `1.3.x`/`1.4.x` product binding exists. The `1.2.0` Swift binding already exposes path/network watchers and path snapshots, so no pin change is needed for P4-04. Live roaming and relay failover remain unqualified; see `docs/research/iroh-product-upgrade-2026-11-12.md`.

---

<!-- source: docs/adr/022-openssl-p256-group-arithmetic.md -->

# ADR-022: OpenSSL P-256 group arithmetic for native AD-PAIR-1

- **Status:** Accepted — native SPAKE2+ adapter implemented
- **Date:** 2026-11-07
- **Deciders:** Engineering lead, security owner
- **Scope:** iOS pairing cryptography, dependency admission, native/browser parity
- **Supersedes:** None
- **Amends:** ADR-003 dependency admission for the OpenSSL binary distribution; ADR-011 native AD-PAIR-1 implementation
- **Amended by:** ADR-023 OpenSSL scrypt for native SPAKE2+ password registration
- **Related:** ADR-011, ADR-012, ADR-021, ADR-023

## Context

The browser implements RFC 9383 SPAKE2+ over P-256, including arbitrary scalar multiplication, point addition and subtraction. Apple CryptoKit exposes P-256 key generation, ECDH, signatures and hashing, but it does not expose the group operations needed to compute `x*P + w0*M`, `S - w0*N`, `y*S` or `y*L`.

Implementing P-256 field and group arithmetic in AirDesk would create a new security-critical cryptographic primitive with no independent audit. Using a different curve or changing the AD-PAIR-1 suite would break browser/native interoperability.

## Decision

Use the existing audited OpenSSL 3.x implementation through the `OpenSSL` SwiftPM binary distribution at `https://github.com/krzyzanowskim/OpenSSL-Package.git`, pinned to `3.6.5000` (OpenSSL 3.6.5).

The dependency is admitted only for P-256 group arithmetic:

- the adapter is isolated in `NativeP256Group` and `Spake2PlusP256`;
- CryptoKit remains the source for SHA-256, HMAC, HKDF and AES-GCM;
- OpenSSL is not used as a TLS stack, identity store or general-purpose crypto API;
- the browser keeps its existing WebCrypto/noble implementation;
- the Android implementation remains independent.

## Admission evidence

| Gate | Evidence |
| --- | --- |
| License | OpenSSL 3.x is Apache-2.0; the SwiftPM distribution declares Apache-2.0 and ships OpenSSL notices |
| Maintenance | OpenSSL is an actively maintained upstream security project; `krzyzanowskim/OpenSSL-Package` is the maintained SwiftPM distribution |
| Security reporting | OpenSSL security policy and release process apply to the pinned upstream version |
| Platform fit | Prebuilt XCFramework supports iOS 17.5, simulator and device slices |
| Upstream evidence | Pinned OpenSSL 3.6.5 release; the AirDesk tests validate the RFC 9383 P-256 vector and the browser AD-PAIR-1 fixture |
| AirDesk evidence | `NativeP256Tests` covers encoding, scalar range and malformed points; `Spake2PlusP256Tests` reproduces the RFC 9383 shares, `Z`, `V`, transcript, keys and confirmations; full iOS suite passes |
| Supply chain | Exact SwiftPM version and package checksum; framework slice is approximately 4.9 MB (`ios-arm64`) |
| Exit strategy | Remove the adapter if CryptoKit exposes full P-256 point arithmetic or a narrower audited P-256 group package is admitted |

## Consequences

- Native AD-PAIR-1 can reproduce the browser SPAKE2+ exchange without a protocol fork.
- The iOS binary gains the pinned OpenSSL framework slice and must include OpenSSL attribution.
- Future OpenSSL upgrades require a new exact pin and a repeat of the RFC/browser vector tests.
- OpenSSL is not a general-purpose dependency: new uses require an ADR-003 review.
- Native password-to-scalar scrypt registration is admitted separately by ADR-023; native PIN/QR pairing and SAS are implemented, while browser certificate/exporter binding acquisition remains implementation work under ADR-011.

## Validation

`Spake2PlusP256Tests` reproduces the RFC 9383 vector:

- `M` and `N` compressed constants, registration record `L`, prover share `shareP`, verifier share `shareV`, `Z`, `V`, transcript `TT`, `K_main`, `K_confirmP`, `K_confirmV`, `K_shared`, `confirmP` and `confirmV`;
- prover and verifier sessions accept matching confirmations and derive the same shared key;
- tampered confirmations and malformed/off-curve points fail closed.

---

<!-- source: docs/adr/023-openssl-scrypt-password-registration.md -->

# ADR-023: OpenSSL scrypt for native SPAKE2+ password registration

- **Status:** Accepted — native password registration implemented
- **Date:** 2026-11-07
- **Deciders:** Engineering lead, security owner
- **Scope:** iOS pairing cryptography, password registration, native/browser parity
- **Supersedes:** None
- **Amends:** ADR-003 dependency admission and ADR-022 OpenSSL use for native AD-PAIR-1
- **Related:** ADR-011, ADR-012, ADR-022

## Context

RFC 9383 maps a password or PIN to the SPAKE2+ registration scalars `w0` and `w1` with scrypt. The browser already implements the profile `N=32768`, `r=8`, `p=1`, `dkLen=80` and reduces each 40-byte half modulo the P-256 order. Native pairing must reproduce that profile byte-for-byte so a PIN registered on one platform can complete pairing on the other.

CryptoKit does not expose scrypt. Writing a new password-based key-derivation function in AirDesk would create another security-critical primitive without independent review.

## Decision

Use the OpenSSL 3.6.5 `EVP_PBE_scrypt` implementation from the dependency already admitted by ADR-022, pinned through `OpenSSL-Package` `3.6.5000`.

The use is limited to native SPAKE2+ password registration:

- the profile is fixed at `N=32768`, `r=8`, `p=1`, `dkLen=80`, with a 16–64 byte salt and a 64 MiB memory ceiling;
- password strings are normalized with NFKC and encoded as UTF-8;
- the scrypt input is the browser-compatible length-prefixed `password || idProver || idVerifier` material;
- each 40-byte output half is reduced modulo the P-256 group order, and a zero `w1` is rejected;
- the registration record remains `L = w1*P` through `NativeP256Group`;
- OpenSSL is still not used as a TLS stack, identity store or general-purpose crypto API;
- Android remains independent.

## Admission evidence

| Gate | Evidence |
| --- | --- |
| License | Same Apache-2.0 OpenSSL 3.6.5 distribution admitted by ADR-022 |
| Maintenance | Same actively maintained upstream and SwiftPM distribution |
| Platform fit | Same pinned XCFramework; no new dependency or binary slice |
| Upstream evidence | OpenSSL `EVP_PBE_scrypt` implements the standard scrypt KDF |
| AirDesk evidence | `Spake2PlusP256Tests` matches a Node/OpenSSL scrypt fixture for the canonical password material, `w0`, `w1`, salt handling and registration record; the full iOS suite passes |
| Exit strategy | Replace the call if CryptoKit exposes scrypt or a narrower audited scrypt package is admitted |

## Consequences

- Native PIN registration interoperates with the browser profile without a protocol fork.
- The same OpenSSL attribution, pinning and upgrade-review requirements as ADR-022 apply.
- A new OpenSSL use requires an ADR-003 review; this ADR admits only scrypt password derivation.
- Native PIN/QR pairing and SAS are implemented; browser certificate/exporter channel binding remains implementation work under ADR-011.

## Validation

`Spake2PlusP256Tests` covers:

- the canonical password material vector;
- the known cross-platform `w0`/`w1` fixture for `correct horse battery staple`, a 32-byte salt and `client`/`server` identities;
- salt, password and identity binding;
- 16–64 byte salt bounds and empty-password rejection;
- derived registration records and an interactive prover/verifier session using password-derived scalars.

---

<!-- source: docs/adr/024-shared-core-and-ffi-boundary.md -->

# ADR-024: Shared core and FFI boundary

- **Status:** Accepted — additive implementation; fixture-equality and cutover gates remain
- **Date:** 2026-11-09
- **Updated:** 2026-11-13 — P3-08 adds the staged feature-flag control plane; iOS movement and iOS/web sync are cut over with native fallback; envelope and pairing remain gated. On 2026-11-30 the envelope, pairing and Android workspace sync paths became availability-probed with default-on shared-core cutover (native fallback preserved); the pairing independent-review gate was waived by the repository owner, with the external audit still recommended. On 2026-12-01 the native (iOS/Android) and web ADFP envelope call sites began routing encode/decode through the shared-core codec first, keeping the native FlatBuffers path as a silent fallback for any core failure or unsupported payload type. On 2026-12-01 the repository owner approved the P3-09 deletion gates (shared-fixture equivalence plus the rollback tag `mvp-p4-11-2026-11-13`), and the duplicated native paths were removed: the iOS movement filter, the iOS workspace sync merge engine and offline queue, the iOS and Android ADFP envelope Input/Control codecs, and the legacy `protocol/rust` shim. Those call sites are now core-only; a core failure surfaces as a typed error (or, for the movement filter, a pass-through with fallback telemetry) instead of a silent native fallback. Web keeps its native merge/envelope/movement paths until its product loaders wire the WASM adapters, and pairing remains native pending the recommended external audit
- **Deciders:** Engineering lead, security owner, platform owners
- **Scope:** Shared Rust core, Swift/Kotlin/wasm bindings, compatibility fixtures, cutover, rollback and ownership
- **Supersedes:** None
- **Amends:** ADR-003, ADR-008, ADR-010, ADR-017, ADR-018, ADR-021
- **Related:** ADR-004, ADR-011, ADR-012, ADR-013, ADR-022, ADR-023

## Context

The same protocol and input semantics are currently implemented in several places:

- Swift ADFP and input codecs;
- TypeScript browser codecs;
- Kotlin Android ADFP and fabric sessions;
- Rust protocol research code;
- Swift, TypeScript, Kotlin and Rust pairing/crypto helpers.

These copies already require fixture checks to stay aligned. Adding resource-compound RPC, blob handles, movement filtering, remote runtime state and DeviceAgent contracts will increase the number of duplicated state machines. The masterplan proposes a shared Rust core to reduce that duplication.

A shared core is not free:

- an FFI boundary is security-sensitive and easy to misuse;
- UniFFI, JNI, Swift binary packaging and WASM bindings have different lifecycle and threading rules;
- iOS and Android platform APIs, permissions, Keychain/Keystore, PTY, Iroh endpoints and display capture cannot move into portable Rust;
- crypto extraction can create drift from the audited Swift/web paths;
- deleting native implementations before fixture parity removes the rollback path.

This ADR defines what may move, what must stay native, how compatibility is proved, and how a cutover can be reversed.

## Decision

### 1. Add a workspace under `core/`; do not replace the product path yet

The shared core is a Cargo workspace:

```text
core/
  Cargo.toml
  airdesk-protocol/   ADFP envelopes, FlatBuffers validation and typed payloads
  airdesk-core/       deterministic state machines and pure algorithms
  airdesk-ffi/        UniFFI/C-ABI exports for Swift and Kotlin
  airdesk-wasm/       browser bindings
```

- The core is additive until each migration gate passes.
- No existing native implementation is deleted in the same change that introduces its Rust replacement.
- The product does not depend on the core being present at runtime until its feature flag is enabled.
- `core/` must be buildable and testable without Xcode, Android Studio or a browser.

Implementation note (2026-11-12): the `core/` Cargo workspace now contains `airdesk-core`, `airdesk-protocol`, `airdesk-pairing`, `airdesk-sync`, `airdesk-ffi` and `airdesk-wasm` crates. P3-02/P3-03 moved the packed input, movement/one-euro, ADFP envelope and resource compound/blob codecs into `core/airdesk-protocol`; the legacy `protocol/rust` crate was a compatibility shim that re-exported them until P3-09 removed it (2026-12-01). P3-04 added `core/airdesk-pairing` for the AD-PAIR-1 transcript, SAS, HKDF schedule and scrypt registration; P3-05 adds research-only RFC 9383 SPAKE2+ over P-256 with RFC-vector, `confirmV`-first, cofactor/subgroup and zeroization tests, plus a non-authoritative UniFFI preview export that stays behind P3-08 flags; the owner accepted the MVP review gate, external audit remains recommended, and product wiring/cutover remains disabled. P3-06 adds generated UniFFI Swift/Kotlin bindings and a debug-only ABI smoke call, packaged through a local XCFramework package on Apple and generated JNI libraries on Android. P3-07 adds deterministic wasm-bindgen smoke exports and a browser adapter that stays inert unless explicitly enabled. P4-11 adds `core/airdesk-sync`, ADR-028, a platform snapshot facade and UniFFI/WASM sync exports. P3-08 adds persisted per-feature flags on iOS, web and Android with native rollback, cuts over the iOS one-euro movement filter and the iOS/web workspace snapshot merge, and reports explicit fallbacks for envelope (binding unavailable) and pairing (independent review required). Android exposes a core-first workspace sync merge runtime through the `coreSyncMergeSnapshots` binding with availability-gated cutover. The ADFP envelope codec is additionally exported as `core_adfp_encode`/`core_adfp_decode` through UniFFI and wasm-bindgen, validated against `protocol/fixtures/adfp/envelope-v1.json` (decode equivalence — the FlatBuffers contract — not byte equality). Envelope, pairing and Android workspace snapshot merge are availability-driven: each platform probes the binding and defaults to shared-core when the probe passes. On 2026-11-30 the repository owner waived the pairing independent-review gate so the pairing cutover could proceed; the cutover keeps the native fallback path and the external audit of the core pairing code remains recommended before any native-path removal. The existing `core/airdeskd` daemon remains a separate workspace under the ADR-026 carve-out. No Swift, TypeScript, Kotlin or remaining production protocol code has moved, and this approval does not waive any acceptance gate. On 2026-12-01 the production ADFP envelope call sites adopted the boundary above without moving any codec logic: `AdfpFabricSession` (Kotlin) and `ADFPEnvelopeCodec` (Swift) now try `coreAdfpEncode`/`coreAdfpDecode` first for input/control envelopes through a small per-platform bridge, fall back to the native FlatBuffers path on any core error or unsupported payload type, and keep the shared `protocol/fixtures/adfp/envelope-v1.json` fixture as the conformance baseline for the canonical JSON builders/mappers. Later on 2026-12-01, under the owner-approved P3-09 gates, the native FlatBuffers Input/Control fallback paths were removed on both platforms: those envelopes are now core-only, a core failure surfaces as a typed error instead of a native fallback, and the shared fixture remains the conformance baseline for the canonical JSON builders/mappers.

### 2. Rust owns deterministic, platform-neutral logic first

The initial migration set is deliberately narrow:

- ADFP envelope parsing and serialization, file identifier/version/size/expiry checks;
- shared typed payload validation;
- resource-compound and blob-handle semantics;
- input/movement normalization and the one-euro filter;
- canonical JSON/fixture hashing and deterministic test vectors;
- pure capability-lease attenuation and revocation-set evaluation;
- protocol constants and compatibility checks.

Later candidates require an amendment or a new ADR:

- cryptographic primitives and key schedules;
- CRDT/operation-log merge;
- transport framing above the Iroh/WebSocket adapter;
- remote runtime state machines.

Crypto remains on the audited existing paths until RFC vectors, cross-language fixtures, independent review and constant-time/performance evidence exist for the Rust path. No crypto cutover is allowed on the strength of one implementation.

### 3. Platform I/O and authority remain native

The following do not move into the shared core:

- SwiftUI/Compose/browser UI and lifecycle;
- Keychain, Android Keystore, Secure Enclave and platform identity storage;
- Iroh endpoint ownership and platform networking;
- SSH, local PTY and process spawning;
- display capture, presentation and `OriginPolicy`;
- camera, microphone, location and OS permission prompts;
- file-picker and unrestricted filesystem access;
- workspace authority, host-role handoff and session ownership;
- audit logging and user-visible consent.

The core receives data and returns typed results. It does not receive an ambient handle to the host process, filesystem, network or platform permission APIs.

### 4. Binding choices

| Consumer | Binding | Rules |
| --- | --- | --- |
| Swift/iOS | UniFFI-generated Swift from `airdesk-ffi` | XCFramework or static library pinned by checksum; no runtime downloads |
| Kotlin/Android | UniFFI-generated Kotlin/JNI from `airdesk-ffi` | ABI per Android ABI; no reflection-based dispatch |
| Browser | `wasm-bindgen`/WASI from `airdesk-wasm` | Browser-safe subset only; no native filesystem/network imports |
| Rust tests/probes | direct crate APIs | Must not depend on platform bindings |

- UniFFI is the default. A hand-written C ABI is allowed only if UniFFI cannot express a required type safely, and needs an ADR amendment.
- Every exported operation has a versioned, typed error. Unknown required versions fail closed.
- No secret is logged at the boundary. Panics are caught at the FFI edge and mapped to a typed internal error; panic payloads and host paths are not returned to callers.
- Stateful handles are `Send + Sync` or are explicitly documented as single-threaded. The core does not start a global async runtime or call back into platform code while holding a lock.
- The core must not depend on a specific FlatBuffers runtime version at the ABI edge; wire compatibility is defined by the schema and fixtures, not by Rust type layout.

### 5. Fixtures are the source of truth

Cross-language compatibility is demonstrated by committed golden fixtures, not by similar-looking code.

```text
protocol/fixtures/adfp/                 envelope + payload fixtures
protocol/fixtures/resource-compound/    compound walk/open/read/clunk fixtures
protocol/fixtures/resource-blob/        BLAKE3 handle fixtures
protocol/fixtures/input/                movement and one-euro fixtures
protocol/fixtures/crypto/               pairing/key-schedule vectors
protocol/fixtures/device-agent/         DeviceAgent request/health fixtures
protocol/fixtures/host-abi/             WIT conformance fixtures
```

Rules:

- A fixture has an owner, schema version and expected result.
- Swift, TypeScript, Kotlin and Rust consume the same committed bytes.
- Generated bindings and fixtures are checked by `protocol/check.sh` and the core CI workflow.
- A fixture change is a compatibility change and requires review from every consumer owner.
- Tests must reject malformed, truncated, oversized, wrong-version and wrong-file-identifier inputs, not only round-trip valid ones.

### 6. Incremental cutover

A component may move to the core only after all of the following:

1. the fixture set covers valid and invalid behavior;
2. the Rust implementation passes those fixtures;
3. every current implementation passes the same fixtures;
4. differential/fuzz testing finds no divergence;
5. the new path is behind a feature flag or explicit registration;
6. the old path remains available for rollback for at least one release;
7. platform integration tests pass on iOS, Android and web as applicable;
8. dependency/licence checks pass;
9. performance, memory and startup regressions are measured and accepted;
10. the owning platform code is changed in a separate reviewable commit.

The order is: boundary and fixtures → read-only decode/validation → encode/write path → stateful algorithms → crypto only after a separate decision.

### 7. Rollback

- Each migrated component keeps a native fallback until the next release has shipped and the fallback has been exercised once.
- A feature flag or registration switch selects native or core.
- Rollback must not require a schema rollback or data migration.
- Wire-format changes require an additive schema change and a version gate; the core cannot silently reinterpret old bytes.
- Removing the fallback is an explicit task with its own tests and review.

### 8. Ownership

| Area | Owner |
| --- | --- |
| `core/Cargo.toml`, crate layout, Rust APIs | Core owner |
| `core/airdesk-ffi`, UniFFI surface | Core owner + platform owners |
| `core/airdesk-wasm`, browser subset | Core owner + web owner |
| Swift binding integration | iOS owner |
| Kotlin/JNI integration | Android owner |
| `protocol/fixtures/**` | Protocol owner with consumer review |
| `.github/workflows/core.yml`, Android/iOS/web gates | CI owner |
| ADR amendments and cutover approval | Engineering lead + security owner |

One owner changes a boundary at a time. Platform owners do not edit the FFI surface independently of the core owner.

## Consequences

### Positive

- One implementation for deterministic wire and algorithm logic.
- Cross-language drift is caught by fixtures rather than production bugs.
- Rust ownership and fuzzing can be applied to parsers.
- Android, iOS and web can share protocol fixes.
- A rollback path exists during migration.

### Negative

- Adds a Rust toolchain, FFI packaging and per-ABI build complexity.
- Adds a security-sensitive boundary and a second release artifact.
- UniFFI and WASM type coverage will not match all native types.
- Platform teams still own integration and lifecycle.
- Crypto extraction remains a separate, high-risk project.

## Acceptance gates

- `core/` builds on macOS and Linux with the pinned Rust toolchain.
- Swift and Kotlin bindings build from the same `airdesk-ffi` revision.
- Browser WASM builds without native filesystem or network imports.
- ADFP, resource, input and DeviceAgent fixtures produce identical results in Swift, TypeScript, Kotlin and Rust.
- Invalid, truncated, oversized and wrong-version inputs fail with the same typed error class.
- No platform I/O, permission, Keychain/Keystore, PTY, Iroh endpoint or display code appears in the core crates.
- The core starts no global async runtime and leaks no host paths or secrets through errors or logs.
- A migrated component can be switched back to its native implementation without a data migration.
- The native implementation is not deleted until the core path has shipped once and rollback has been exercised.
- Crypto remains native until ADR-022/ADR-023 fixture equality and an independent review are complete.

## Options considered

| Option | Why not chosen |
| --- | --- |
| Keep all implementations native | Duplicates parsers and state machines across four languages; drift increases with resource RPC and blob handles |
| Move the entire app to Rust | UI, platform permissions, Iroh endpoint, PTY and display integration are platform-owned |
| One big-bang Rust rewrite | Removes rollback, blocks platform work and cannot be verified before cutover |
| Custom C ABI for all platforms | Memory-unsafe and drifts across Swift/Kotlin/JS; UniFFI gives typed bindings |
| Move crypto first | Highest risk and least tolerant of divergence; protocol/fixtures must come first |
| WASM-only shared core for native apps | Adds a runtime and sandbox boundary where a native library is simpler; keep WASM for the browser |

## Open questions

- Which UniFFI version is pinned for the first FFI implementation? UniFFI resolves to 0.31.2 from the 0.31.1 constraint; Rust is pinned to 1.98.1 in `core/rust-toolchain.toml`.
- Does the iOS packaging path need an XCFramework or can a static library plus SwiftPM binary target be used? P3-06 uses a generated framework XCFramework exposed through a local Swift package.
- Is Android 16 KB page-size support required for the first `airdesk-ffi` release?
- Which benchmark corpus and thresholds gate a component cutover?

---

<!-- source: docs/adr/025-host-capture-platform.md -->

# ADR-025: Host capture and media pipeline platform

- **Status:** Accepted — iOS app-surface capture selected; media implementation gated by P5-02/P5-03
- **Date:** 2026-11-10
- **Deciders:** Engineering lead, iOS owner, media owner, security owner
- **Scope:** Initial host capture source, iOS ReplayKit boundary, encoder placement, capture lifecycle, deferred full-device and macOS paths
- **Supersedes:** None
- **Amends:** None
- **Related:** ADR-003, ADR-005, ADR-006, ADR-012, ADR-013, ADR-018, ADR-021, ADR-024

## Context

The current app target is iOS 17.5 with Mac Catalyst disabled. `ScreenCaptureKit` is a macOS API and therefore cannot be used by the current iOS host target. The media plan still needs a concrete capture platform before P5-02 writes an encoder pipeline.

The repository has three materially different possible host shapes:

- an iOS app that presents and captures an AirDesk-owned workspace;
- an iOS device that captures the whole display, including other applications;
- a separate macOS host agent that captures windows or displays;
- an external host process on another operating system.

Those shapes have different permission, lifecycle, memory and transport boundaries. Conflating them would produce a pipeline that claims capabilities it cannot provide. In particular:

- in-app ReplayKit captures only the AirDesk app's own surfaces, not the whole device;
- a Broadcast Upload Extension can capture the whole display, but runs in a separate, memory-constrained process and needs its own target, shared-container and transport/IPC decision;
- `ScreenCaptureKit` requires a macOS target;
- an external host process does not solve capture on iOS and remains a separate backend.

ADR-006 already assigns per-window macOS capture to a separate ScreenCaptureKit host agent. This ADR decides the first media implementation that fits the current iOS app without silently redefining that decision.

## Decision

### 1. Use in-app ReplayKit for the first iOS host capture path

The initial host capture source is `RPScreenRecorder.startCapture` in the AirDesk iOS app, capturing AirDesk-owned workspace surfaces.

- Capture starts only after explicit user action and an authorized display-capture capability lease.
- Capture stays in the app process so capture lifecycle, encoder ownership, capability checks and transport remain under one authority boundary.
- The user-visible ReplayKit recording indicator is expected and must not be suppressed.
- Capture stops on session end, explicit user stop, app termination, loss of the required lease, capture failure, or when the platform invalidates the capture session.
- Capture does not persist frames or audio, and frame contents are never logged.

This path intentionally does not claim whole-device capture.

### 2. Full-device broadcast capture is deferred

A Broadcast Upload Extension using `RPBroadcastSampleHandler` is the only viable route considered here for whole-display iOS capture. It is not part of the initial P5-02 implementation.

Adding it later requires an ADR amendment that defines:

- the extension target, entitlements and App Group/shared Keychain access;
- whether encoding occurs in the extension or in the app;
- the bounded IPC or in-extension transport path;
- how capability leases, identity and authority survive app suspension;
- memory-pressure behavior and extension termination recovery;
- a user-visible explanation of the difference between app-surface and whole-device capture.

No whole-device, other-app, system-UI or protected-content capture is claimed before that gate passes.

### 3. Do not use ScreenCaptureKit on the iOS target

`ScreenCaptureKit` is permitted only in a separate macOS host target. It must not be linked, conditionally compiled or hidden behind an iOS code path.

The macOS per-window host remains under ADR-006 and needs its own target, permissions, signing, distribution and qualification work. P5-02/P5-03 may define platform-neutral capture and encoder boundaries, but they do not create or claim a macOS host.

### 4. External host processes are a separate backend

A Linux/Windows/macOS external host process may later provide capture under ADR-006 and ADR-017. It is not the selected path for the current iOS app and does not satisfy P5-02 by being present on another machine.

### 5. Capture boundary

P5-02 introduces a small capture boundary in `AirDesk/Display`:

```text
ReplayKit capture
  -> DisplayCaptureSource (CMSampleBuffer/CVPixelBuffer)
  -> bounded encoder input
  -> VideoToolbox encoder
  -> existing display transport under ADR-005/ADR-013
```

Rules:

- `DisplayCaptureSource` is mockable; unit tests do not require a physical capture session.
- ReplayKit callbacks and VideoToolbox work stay off the main thread.
- The encoder input queue is bounded. A slow encoder drops frames and requests a keyframe; it never blocks the capture callback or grows an unbounded backlog.
- Capture and encoder resources are released on stop, failure and termination.
- HEVC hardware encoding is the preferred codec when capability detection confirms it; H.264 is the required fallback. AV1 remains detection-only research and is not claimed.
- `CVPixelBuffer`/`IOSurface` and pooled buffers are preferred to avoid avoidable full-frame copies. Format conversion may still be required. “Zero-copy” is not claimed until a measured pipeline demonstrates it.

### 6. Transport and protocol separation

This ADR selects a capture source; it does not define a new wire format. Encoded display frames use the existing display channel and capability-lease rules under ADR-005, ADR-012 and ADR-013.

P5-02 must not claim glass-to-glass latency, frame pacing, hardware codec support or remote-display quality. Those remain P5-03 and later qualification gates.

### 7. Project targets

P5-01 adds no new Xcode target and no capture code.

- P5-02 may add source files to the existing `AirDesk` target.
- A Broadcast Upload Extension or macOS host target requires a separate target decision and must not be added merely to make an API compile.
- `project.yml` remains the source of truth; generated project files stay untracked.

## Consequences

### Positive

- Uses an API available on the current iOS 17.5 target.
- Avoids a second process, shared-container IPC and extension memory limits for the first pipeline.
- Keeps capture, lease checks and transport in the same authority boundary.
- Allows mock-source unit tests and bounded-queue tests without physical capture hardware.
- Leaves the macOS per-window host and whole-device iOS broadcast path available as explicit, separately gated extensions.

### Negative

- Only AirDesk-owned surfaces are captured in the first implementation.
- The app must be active for the initial capture path; background or whole-device capture is not available.
- Protected or system content may be omitted by ReplayKit and cannot be promised.
- VideoToolbox may require pixel-format conversion, so the first pipeline may not be zero-copy.
- Adding whole-device capture later requires a target, IPC/transport and security review that this ADR does not perform.

## Options considered

| Option | Decision |
| --- | --- |
| In-app ReplayKit (`RPScreenRecorder`) | Selected for the first iOS implementation; captures AirDesk-owned surfaces only |
| Broadcast Upload Extension | Deferred; required for whole-display iOS capture, but needs a separate target, IPC/transport and suspension model |
| Separate macOS host with ScreenCaptureKit | Deferred to ADR-006 target work; valid for macOS windows, not the current iOS target |
| External host process | Deferred; does not provide iOS capture |
| ScreenCaptureKit in the iOS target | Rejected; unavailable on iOS |
| No capture pipeline | Rejected; P5-02/P5-03 would remain blocked and remote display claims would remain impossible |

## Acceptance gates

This decision is complete when:

- ADR-025 and the ADR index record the selected initial host path;
- the masterplan marks P5-01 as decided without claiming media implementation;
- no ScreenCaptureKit symbol, target or iOS fallback is introduced;
- P5-02 defines a mockable capture source, bounded encoder queue, typed failures and lifecycle cleanup before any physical-capture claim.

P5-02 must stop and amend this ADR if:

- in-app ReplayKit cannot supply the required AirDesk workspace surfaces;
- the required capture rate or pixel format cannot reach a hardware encoder within the measured memory budget;
- a product requirement needs whole-device or other-app capture;
- the implementation would require an extension or macOS target without a separate decision.

## Open questions

- Which exact ReplayKit capture dimensions and frame rate are supported on the oldest target devices?
- Does the first pipeline require a Metal/vImage conversion stage before VideoToolbox, and what is its measured cost?
- Which display channel payload and keyframe/recovery semantics should P5-02 freeze with fixtures?
- Should the first release expose app-surface capture only, or keep the control disabled until P5-03 pacing is available?

---

<!-- source: docs/adr/026-persistent-pty-daemon.md -->

# ADR-026: Persistent PTY daemon boundary

- **Status:** Accepted — implementation in progress (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-11
- **Deciders:** Engineering lead, security owner, platform owners
- **Scope:** `airdeskd`, persistent PTY ownership, ADFP terminal attachment, leases, replay and client lifecycle
- **Supersedes:** None
- **Amends:** ADR-007, ADR-010, ADR-024
- **Related:** ADR-008, ADR-012, ADR-013, ADR-018, ADR-021

## Context

ADR-024 keeps SSH, local PTY and process spawning outside the shared portable Rust core. That boundary is still correct: `airdeskd` owns an ambient OS process, a filesystem path, a listening socket and a child PTY, while the shared core receives typed data and returns typed results.

The product still needs a persistent terminal whose process survives controller disconnects. A controller may detach, reconnect, or attach from a second device and must receive a bounded replay without restarting the shell. Putting this state machine in `airdesk-core` would violate ADR-024. Leaving it entirely on each client would duplicate replay, lease and multi-client policy.

## Decision

### 1. `core/airdeskd` is a standalone daemon, not a shared-core crate

`core/airdeskd` is an isolated Cargo package with its own `[workspace]` and lockfile. It is not a member of the shared `core` workspace and must not be linked into iOS, Android, web or UniFFI/WASM targets.

The daemon may depend on the protocol crate for generated ADFP types. It must not depend on `airdesk-core` or `airdesk-ffi`.

### 2. The daemon owns only terminal I/O and attachment state

The daemon owns:

- the PTY master/slave pair and child process;
- reads, writes and window resizes;
- a bounded replay buffer;
- attached client membership and per-client outbound queues;
- local lease-file loading and lease authorization.

The daemon does not own workspace authority, device identity, pairing, capability issuance, display sessions, audit policy or user consent. Those remain in the existing native/browser paths.

### 3. ADFP terminal messages are additive

`TerminalMessage` is an additive member of the separate `FabricPayload` union. The v1 `MessagePayload` union and existing `Envelope` members remain unchanged.

A terminal frame carries:

- type (`attach`, `attached`, `data`, `resize`, `detach`, `exit`, `error`);
- session and client identifiers;
- an optional `CapabilityLease` reference;
- data sequence, replay-from sequence and oldest retained sequence;
- raw PTY bytes for `data`;
- columns, rows, exit code, message and replay-truncation flag.

Raw terminal bytes are not interpreted as UTF-8 by the daemon. Sequence numbers order replay and let clients drop duplicates.

Transport framing is a 4-byte big-endian length prefix around the FlatBuffer envelope, capped at 1 MiB. A transport binding must validate the length before reading the payload.

### 4. Leases gate every terminal operation

The initial capability URI is `airdesk://pty/spawn`. Requests carry only a lease id; the daemon checks it against locally provisioned leases.

- `attach` requires an unexpired, non-revoked lease with the spawn capability;
- `write`, `resize` and `detach` require an attached client and a currently valid lease;
- attaching checks the lease before allocating replay or client state;
- expiry or revocation ends the attachment on the next operation;
- the daemon never logs terminal bytes or lease secrets.

This is local enforcement only. Issuance, distribution and revocation transport remain under ADR-012 and are not implemented by this decision.

### 5. Replay is bounded and sequence-based

The default replay budget is 256 KiB or 4096 chunks, whichever is reached first; each PTY read is at most 8 KiB. When the buffer is full, the oldest chunks are discarded.

`attach` supplies `replay_from_sequence`; `attached` returns the oldest retained sequence and whether replay was truncated. Clients must treat a gap as truncation, not as ordered data, and must not claim zero lost bytes when the truncation flag is set.

The daemon must not grow the replay buffer based on client requests.

### 6. Client lifecycle is explicit and bounded

- Up to 8 clients may attach to one session by default.
- Each client has a bounded outbound queue; a slow client is removed rather than blocking PTY readers.
- Detach removes only that client.
- The child PTY is closed and SIGHUP is sent when the session is closed.
- Reconnect creates a new client id and resumes from the last accepted sequence.

### 7. Unix socket is the first binding

The initial daemon listens on a local Unix domain socket. It is not a network-exposed service and makes no SSH, Iroh, WebSocket or local-forward transport claim.

Authentication of the socket peer is delegated to the host OS socket permissions. Lease checks are defense in depth, not a replacement for transport authentication.

### 8. Rollback and qualification

The daemon is additive. Clients may keep the existing direct SSH PTY path until terminal attach/replay integration is tested.

No physical-device, live-network, process-survival-under-network-migration, zero-lost-byte or latency qualification is claimed from loopback/Unix-socket tests. P5-05 owns OSC 133 replay and handoff behavior.

## Consequences

- Persistent PTY behavior no longer forces platform I/O into the shared core.
- Terminal attachment has its own process and failure domain.
- The daemon needs its own build, test, packaging and supervision story.
- Lease issuance and transport authentication remain separate, incomplete work.
- ADFP gains a terminal payload without changing the v1 baseline union.

## Verification

- `cargo test --offline` in `core/airdeskd` covers frame round-trips, bounded replay/truncation, multi-client attach, reconnect sequence, lease denial/revocation/expiry, operation authorization, Unix-socket framing and a real `/bin/sh` PTY byte tee.
- `protocol/check.sh` must pass after generated bindings change.
- Swift client coverage validates ADFP encode/decode, split length-prefixed frames and duplicate/sequence replay handling.
- These tests are code-level evidence only. They do not satisfy live-network or physical-device gates.

---

<!-- source: docs/adr/027-terminal-engine-standardization.md -->

# ADR-027: Standardize on WTerm with the Ghostty WASM core

- **Status:** Accepted
- **Date:** 2026-11-12
- **Deciders:** AirDesk terminal and web platform
- **Related:** ADR-003, ADR-007, P4-07, P4-08, P4-09, P4-10

## Context

ADR-007 selected WTerm with `@wterm/ghostty` as the production terminal stack,
but left the decision `Proposed` and required a qualification gate. P4-07 asks
for a benchmark of `libghostty-vt` and `@wterm/ghostty` against the current
engine for size, VT coverage, selection, accessibility and license before any
replacement.

The product terminal runs inside a cross-origin-isolated WKWebView and is also
used by the bundled DesktopShell and preview surfaces. It must remain offline,
must not regress DOM selection or accessibility, and must keep the current
`TerminalEngine` adapter and OSC 133 semantic/agent features.

## Decision

1. **WTerm remains the production terminal.** `@wterm/dom` owns rendering,
   input, native DOM selection, search, clipboard coordination and accessibility.
2. **`@wterm/ghostty` remains the production core.** The pinned 0.5.7 WASM core
   is loaded from the bundled `terminal-core.wasm` with a 16 MiB scrollback
   budget. The built-in `@wterm/core` remains the lightweight fallback/preview
   core.
3. **`libghostty-vt` is not adopted as the browser engine.** Version 0.6.3 is an
   unofficial Bun/native FFI binding (`bun:ffi`, `dlopen`, `JSCallback`) with no
   browser or WASM export, no iOS/WKWebView target, no DOM selection or
   accessibility layer, and an 18 MB unpacked native package. Its inspected
   tarball also omits the binding's Apache-2.0 `LICENSE` file.
4. **No replacement is scheduled.** A future engine change must first satisfy
   the gates in “Consequences” and be recorded in a new ADR.
5. **P4-10 may rely on WTerm's `renderingPaused` API** for inactive-pane
   painting suspension; no terminal-engine replacement is a prerequisite.

## Evidence

The benchmark method, commands and measurements are in
`docs/research/terminal-engine-benchmark-2026-11-12.md`. Key results:

| Measure | WTerm + `@wterm/ghostty` | `libghostty-vt` 0.6.3 |
| --- | --- | --- |
| Browser delivery | 355,162 B JS + 13,537 B CSS + 597,635 B WASM | Native Bun FFI; no browser/WASM export |
| Packaged size | Three Apache-2.0 npm packages | 6.59 MB tarball, 19.08 MB unpacked |
| VT conformance | 12 passing tests across built-in and Ghostty cores | No browser harness; native API only |
| Selection | DOM-native selection and history selection | None provided |
| Accessibility | Labels, input hints, live announcements, DOM text | None provided |
| License | Apache-2.0 with `LICENSE` files | Apache-2.0/MIT metadata; missing binding `LICENSE` in tarball |
| Platforms | WKWebView, DesktopShell, previews | macOS arm64 and Linux; no iOS or darwin-x64 |

The current Ghostty core also retains the 5,000-line scrollback gate with zero
discarded lines and exposes `renderingPaused`, so P4-10 does not need an engine
migration.

## Consequences

- The terminal stack remains WTerm plus the Ghostty WASM core, behind the
  existing `TerminalEngine` adapter.
- `libghostty-vt` remains a research reference only; it cannot be shipped in the
  iOS web surface or used as a replacement for the DOM renderer.
- ADR-007 remains the historical selection record and is amended in practice by
  this standardization decision; its remaining qualification gaps are tracked by
  P4-07/P4-10 rather than by an engine swap.
- A future replacement must provide:
  1. a browser/WASM build with a WKWebView loading path;
  2. DOM selection, clipboard, IME/composition, search and accessibility parity;
  3. VT fixtures matching or exceeding the current two-core matrix;
  4. complete Apache-2.0 and upstream MIT license files;
  5. a measured payload budget against the current baseline;
  6. a production rollback path to `@wterm/ghostty`.
- No Cast, physical-device or performance claim follows from this decision.

---

<!-- source: docs/adr/028-operation-based-workspace-sync.md -->

# ADR-028: Operation-based workspace sync

- **Status:** Accepted — core operation log and snapshot facade implemented; iOS/web cutover landed; Android merges snapshots through the shared-core `coreSyncMergeSnapshots` binding via `WorkspaceSyncRuntime` with availability-gated cutover; Android gained the sealed sync-envelope codec, persistent outbox, fabric SYNC-channel transport and coordinator (`WorkspaceSyncCoordinator`) validated against `protocol/fixtures/sync/envelope-v1.json`
- **Date:** 2026-11-13
- **Deciders:** Workspace and shared-core engineering
- **Related:** ADR-009, ADR-016, ADR-020, ADR-024, P3-03, P4-11

## Context

On 2026-11-30 the Android transport layer landed: `SyncEnvelopeCodec` mirrors
the web/iOS AES-256-GCM + HKDF-SHA256 sealed-envelope wire contract (12-byte
nonce, 128-bit tag, canonical AAD JSON array, standard padded base64),
`WorkspaceSyncOutbox` persists the pending envelopes and per-sender replay
guards on `KeyValueStore`, `FabricSyncTransport` binds the reliable
`SYNC(5)` fabric channel, and `WorkspaceSyncCoordinator` orchestrates
publish/flush/receive with a core-first snapshot merge through
`WorkspaceSyncRuntime` (graceful skip when the binding is unavailable).
App-level wiring onto live fabric connections remains pending.

The current workspace sync path carries field patches with `revision` and
`deviceId`, then applies `lww`, `append-log` or `manual` merge classes at the
receiver. That model is covered by a deterministic conflict corpus, but the
authoritative order is still the host's receive order. Offline peers and
multiple writers therefore depend on rebasing and retry logic rather than a
single convergent history.

P4-11 requires an operation log with Lamport/actor ordering, deterministic
offline and multi-writer convergence, and preservation or migration of the
existing merge fixtures. P3-03 and P1-02 are complete, and ADR-024 makes the
additive Rust core the place for platform-neutral deterministic logic.

## Decision

1. **Operations are the synchronization unit.** An operation has a globally
   unique `id`, an `actor`, a positive `lamport` timestamp and one of two
   intents:
   - `set-field { path, value }`;
   - `append-entry { path, key, value }`.
2. **The total order is `(lamport, actor, id)`.** Lamport values order causally
   related edits; the actor id breaks equal-timestamp ties; the operation id
   breaks any remaining duplicate-actor tie. Projection always sorts by this
   order, independent of network or log-arrival order.
3. **Each actor owns a persistent Lamport clock.** A local operation ticks the
   clock. Observing a remote operation advances the clock to at least that
   timestamp. The clock is not global and does not require a coordinating host.
4. **Logs merge by operation identity.** Merging two logs is a union keyed by
   `id`. Exact replays are idempotent. Reusing an `id` for different content is
   rejected instead of silently choosing a history.
5. **Field metadata still chooses the projection rule.** `lww` takes the last
   operation in total order; `append-log` unions entries by key, sorts keys
   lexicographically and resolves duplicate keys by maximum canonical JSON
   value with total order as the tie-breaker, matching the existing field
   merge; unregistered or `manual` fields take the last operation but report a
   conflict when concurrent values differ.
6. **Conflicts are explicit and convergent.** Both peers choose the same
   deterministic winner — the highest-order operation, or the highest-order
   operation carrying the maximum canonical append value — and report the same
   losing operation ids. A manual conflict is never silently resolved as if it
   had been merged.
7. **The existing field-merge corpus is preserved.** No `lww`, `append-log` or
   `manual` fixture is rewritten or deleted. The new operation-log fixture is
   additive and proves convergence in forward, reverse and flattened merge
   order.
8. **No CRDT or vector-clock adoption follows from this ADR.** The operation
   log is sufficient for the current field model. A different convergence
   model, rich-text collaboration or tombstone scheme requires a new ADR and a
   migration corpus.

## Implementation note (2026-11-13)

`core/airdesk-sync/src/merge.rs` adds the temporary snapshot-to-operation
facade required by the platform flag cutover. It validates workspace/epoch
coordinates, preserves the existing field metadata and empty-field behavior,
translates `lww`/`append-log` values into operations, and emits the existing
platform-shaped apply result. Manual fields remain explicit conflicts.

UniFFI exposes `coreSyncMergeSnapshots` and WASM exposes
`core_sync_merge_snapshots`. iOS `WorkspaceSyncMerge.mergeSnapshots` is
core-only as of P3-09 (2026-12-01, owner-approved rollback tag
`mvp-p4-11-2026-11-13`): the native merge engine, registry, apply hooks and
offline queue were deleted, and a core binding failure now surfaces as a thrown
error instead of a native fallback. Web exposes an optional
`WorkspaceSyncCoreBridge` with the same fallback and keeps its native merge
until its product loaders wire the WASM bridge. Android has no workspace sync
runtime, so only its generated binding changes.

## Consequences

### Positive

- Offline peers can merge logs without a host receive order.
- Replaying a log, or receiving the same operation twice, is harmless.
- Multi-writer conflicts are reproducible and visible.
- The convergence rules live in one shared crate instead of platform-specific
  merge code.

### Negative

- Logs grow with editing history and need compaction or checkpointing before
  production use.
- Every actor must persist its Lamport clock; losing it can produce ties or
  ordering anomalies.
- `manual` fields still require UI resolution even though the projected winner
  is deterministic.
- The current `revision`/`deviceId` patch format is not yet replaced, so a
  temporary translation layer will exist during cutover.

## Acceptance gates

- The operation-log fixture converges to identical fields and conflicts for
  every tested log-merge order.
- Exact operation replay is idempotent and conflicting duplicate ids fail
  closed.
- Operation kinds must match their registered merge class.
- Existing workspace sync fixtures and platform tests remain green.
- Core `fmt`, `clippy -D warnings` and locked tests pass.
- Platform cutover additionally requires UniFFI/WASM sync exports,
  cross-language fixture parity and a rollback path. The exports, shared
  snapshot facade and fixture exist, and the iOS native merge was removed under
  the owner-approved P3-09 gates (2026-12-01). Android has no workspace sync
  runtime, the translation layer is still temporary, and web retains native
  fallback until its product loaders wire the WASM bridge.

## Out of scope

- Replacing the current Swift, TypeScript or Kotlin sync runtime.
- Encrypted transport, key distribution or envelope changes.
- Tombstones, log compaction and checkpoint persistence.
- Multi-user membership or CRDT-based rich-document collaboration.

---

<!-- source: docs/adr/029-unkernel-linux-abi-execution-provider.md -->

# ADR-029: unkernel as a Linux-ABI execution provider

- **Status:** Accepted — research trial, no product cutover (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-30
- **Deciders:** Engineering lead
- **Scope:** Runtime provider registry, execution engine strategy (RT-04), portable tier (RF-05/S6), dependency admission
- **Supersedes:** None
- **Amends:** ADR-004 runtime and execution baseline (adds a candidate Linux-ABI provider); ADR-003 dependency admission for `research/unkernel-probe`
- **Related:** ADR-003, ADR-004, ADR-010, ADR-017, ADR-024, `docs/planning/universal-compute-fabric-research.md` (Q6, RF-05, S6), `docs/research/unkernel-evaluation-2026-11-30.md`

## Context

RT-04 (a native provider path that works without Wanix) is blocked on "an embedded native/WASI 0.2 execution engine and native package format". The universal compute fabric research needs a portable tier that can run existing Linux CLI workloads (scenario S6), and the Wanix path cannot run unmodified distribution binaries.

unkernel (pithings/unkernel) compiles the Linux 7.x kernel to a single wasm module with real Sv48 page tables and runs unmodified aarch64 Linux user space on an in-kernel emulator with a runtime JIT. Measured on the AirDesk research harness (`docs/research/runs/2026-11-30T164232Z-unkernel-baseline/`, `docs/research/runs/2026-11-30T164527Z-unkernel-alpine-baseline/`):

- boot to first kernel output 94.6–110.9 ms;
- `exec(true)` RTT p50 1.67–2.69 ms, p95 2.56–3.53 ms;
- `sudo apk add jq` 1095 ms on Alpine; `jq --version` RTT 8 ms;
- a 200k-line `sort` pipeline 12694 ms (emulated compute, well behind native).

It is fast in the kernel dimension and slow in guest compute, the inverse of the compiled-wasm Wanix path.

## Decision (proposed)

Adopt unkernel as an **additional runtime provider** — a Linux-ABI execution provider — not as a Wanix replacement, subject to the gates below:

1. The provider registers in the existing runtime provider registry (ADR-017) with a pinned provider/world pair `(unkernel, linux/aarch64-abi)`. It is not a WASI 0.2 world; runtime selection that requires a WASI world fails closed with the existing typed errors.
2. Hosts without JSPI report the provider unavailable through the typed provider path; capability detection is explicit and no silent fallback runs a different engine (principle 14).
3. The dependency stays pinned in `research/unkernel-probe/` (SDK MIT, kernel Linux GPL-2.0) and is **not admitted into the product graph** until: (a) a licensing review decides the App Store boundary for the GPL kernel module; (b) an offline-hosting decision covers distro images (no runtime CDN principle); (c) snapshot save/resume and PTY-resize behavior are measured by the RF-05 follow-up scenarios.
4. Wanix remains the portable WASI 0.2 baseline and the default local runtime (principles 4 and 13: Wanix where it fits; vendor extension for a named workload — here, unmodified Linux ABI compatibility).

## Admission evidence

| Gate | Evidence |
| --- | --- |
| License | SDK MIT; kernel Linux GPL-2.0 — product bundling requires a licensing review (gate 3a), research use is unconstrained |
| Maintenance | Active upstream; npm `unkernel` 0.3.0-261130-3ef745b pinned exactly in the probe |
| Platform fit | Node >= 24 and JSPI browsers (Chrome 137+, Safari 27+ per upstream); typed `jspi-unavailable` gate implemented in the probe |
| Upstream evidence | Vendor benchmarks for syscall/fork/JIT tiers reproduced directionally by the AirDesk runs above |
| AirDesk evidence | Two passing S6 runs recorded 2026-11-30 with boot, exec RTT, package install and sort pipeline |
| Supply chain | Distro images fetched from the upstream release with SHA-256 verification; no runtime dependency added to `web/`, iOS or Android |
| Exit strategy | The probe is a self-contained `research/` directory; removing it touches no product code |

## Consequences

- If adopted after the gates, the Linux-ABI provider would give the workspace access to distribution packages (apk/apt) and real PTY semantics (true `SIGWINCH` resize, machine snapshot/resume), addressing RT-04 and two known Wanix-path limitations.
- The GPL kernel module constrains how the provider can ship: host-side (`airdeskd`/Node) or AirDesk-hosted browser page first; App Store iOS bundling only after the licensing review.
- Guest compute throughput stays well behind native and behind compiled-wasm; placement policies (REM-02) must treat the Linux-ABI provider as an I/O-and-ecosystem tier, not a compute tier.
- unkernel's known limits (no IPv6, placeholder DNS without `lookup`, no inbound TCP outside tailnet mode, SMP snapshot resume on same CPU count) become documented provider limitations if adopted.

---

<!-- source: docs/adr/030-airdeskd-fabric-bridge.md -->

# ADR-030: Iroh channel bridge for the persistent terminal daemon

- **Status:** Accepted (owner-approved 2026-11-30)
- **Date:** 2026-11-30
- **Deciders:** Engineering lead (owner approval for the dependency gate)
- **Scope:** `core/airdeskd` dependency admission, host-side terminal fabric deployment (P5-04), CUJ-3/CUJ-7 live process resume
- **Supersedes:** None
- **Amends:** ADR-026 (adds a second binary to the airdeskd carve-out); ADR-003 dependency admission for `iroh` in `core/airdeskd`
- **Related:** ADR-024, ADR-026, `docs/product/critical-user-journeys.md` (Still open row 1), `milestones.md`

## Context

The persistent PTY daemon (`core/airdeskd`, ADR-026) serves the ADFP terminal fabric over a local Unix socket. The controller side is complete and unit-tested: `PersistentTerminalSession`, `PersistentTerminalController`, the `FabricFrameChannel` byte-transport adapter and the `AirdeskdTerminalTransport` Unix-socket adapter on the Swift side, plus the `IrohTerminalFabricTransport` frame transport over the new `IrohFabricChannel.terminal` (7) reliable channel. The `protocol/fixtures/adfp/terminal-frames-v1.json` fixture locks the wire format across the Rust encoder and Swift decoder.

No host-side component connects the Iroh fabric to the daemon socket, so live process resume across the fabric is not deployed. ADR-026 correctly keeps `airdeskd` out of the shared core and out of iOS/UniFFI targets, so the bridge must be a separate host process.

## Decision

1. Add a second binary, `airdeskd-fabric`, to the `core/airdeskd` package (the package stays an isolated workspace under the ADR-026 carve-out). It dials the daemon's Unix socket and serves the ADFP terminal fabric to Iroh peers:
   - ALPN `airdesk/terminal-fabric/0`; the accepted handler is a dumb pipe.
   - Controller-to-daemon: each bidirectional stream carries one frame `[channel=7][u32 BE length][ADFP envelope]`; the bridge strips the channel byte and length prefix and writes the length-prefixed envelope to the socket.
   - Daemon-to-controller: each length-prefixed envelope read from the socket is emitted as one `[7][length][envelope]` stream, matching the Swift `IrohFabricConnection` reliable-frame shape.
   - Lease enforcement, replay, PTY ownership and client lifecycle stay entirely inside the daemon; the bridge holds no keys and no session state.
2. Admit `iroh =1.4.1` and `tokio` into `core/airdeskd`'s dependencies (previously research-only in `research/iroh-probe/`). The probe validated this exact version's API on the AirDesk research harness.
3. Networking defaults are conservative: relay disabled and direct IP transports bound to `0.0.0.0:0` unless `--relay` is passed, which switches to `RelayMode::Default` and clears IP transports. The bridge prints its endpoint id and addresses as JSON for controller dialing.
4. The bridge is additive: without it, airdeskd behaves exactly as before; removing the binary restores the ADR-026 baseline.

## Consequences

- The controller-side `IrohTerminalFabricTransport` can reach a live daemon through this bridge; the remaining deployment step is pointing it at the bridge's endpoint id/ticket and running an end-to-end device session.
- `iroh` pulls a large dependency tree into the airdeskd build; this is contained to the carve-out workspace and does not affect the shared core or the applications.
- Version alignment between the bridge (`iroh` 1.4.1) and the controller (`IrohLib` via `airdesk-ffi`) must be checked on the first live two-device run; QUIC interop is expected but not yet evidenced.

## Admission evidence

| Gate | Evidence |
| --- | --- |
| License | iroh is MIT OR Apache-2.0; tokio is MIT — both are product-admissible under the dependency policy |
| Maintenance | iroh is actively maintained by n0; the exact version is pinned (`=1.4.1`) matching the validated research probe |
| Necessity | The terminal fabric needs a NAT-traversing controller-to-host channel; no existing in-repo transport provides one for the host side |
| Isolation | Contained in the ADR-026 carve-out; the shared `core/` workspace and all app targets are unaffected |
| Verification | `core/airdeskd` `cargo test` includes `tests/fabric_bridge.rs`: a real daemon over a Unix socket behind an in-process Iroh pair — attach receives the `attached` frame, a write frame reaches the PTY handle, and PTY output returns as a sequenced data frame |

---

# ADR-031: Provider-issued terminal grants

- **Status:** Accepted (owner approval 2026-12-07; implementation and qualification gates remain open)
- **Date:** 2026-12-07
- **Deciders:** Product owner
- **Scope:** `core/airdeskd`, terminal capability issuance, `SessionCoordinator` remote-provider flow
- **Supersedes:** None
- **Amends:** ADR-012 capability authorization; ADR-026 persistent PTY daemon boundary; ADR-030 terminal fabric bridge
- **Related:** ADR-003, ADR-008, ADR-009, ADR-024, `docs/planning/architecture-remediation.md`, `milestones.md` M-R

## Context

The terminal fabric currently has strict local lease validation but no production grant issuer for a remote provider. The coordinator must not mint authority for a host it does not control, and the daemon must bind authorization to the authenticated fabric peer rather than an identity asserted in a terminal frame.

## Decision

1. The provider host daemon is the root issuer of terminal capability grants. The requester asks for a grant; it does not mint one locally. No local fallback is allowed for a remote provider.
2. A v1 grant uses signed `COSE_Sign1` with Ed25519 and claims for issuer, subject, audience, capability URI `airdesk://pty/spawn`, session, operations, validity interval and unique token ID. Effective authority is scoped to `(workspace, session, requester, operations, expiry)`.
3. The daemon verifies the issuer chain, signature, attenuation, validity interval and replay guard. The grant exchange occurs on a dedicated fabric channel after peer authentication and before any `Attach`, `Resize` or `Write` frame reaches the PTY path.
4. Existing security invariants remain: transport identity is authenticated out of band; frame `client_id` is never caller identity; unauthenticated peers fail closed; grant scope cannot be widened.
5. SEC-04's bridge maps each allowlisted Iroh endpoint id to its paired device id before the daemon authorizes a lease or grant. The endpoint id is not treated as a device id; the daemon compares the mapped device principal with the requester's identity.
6. The host daemon and fabric bridge are installed and managed as separate per-user macOS services. Trusted endpoint-to-device mappings are loaded dynamically from the Mac pairing registry.
7. The Mac app signs Ed25519 grants through a Keychain-backed in-process signer; private-key bytes are not sent over daemon IPC. This is not a hardware non-exportable signing key: the existing CryptoKit identity key must be loaded by its signer process. Same-UID processes are trusted at the local daemon IPC boundary.
8. Post-quantum key establishment is a separate transport concern, not a reason to change grant-signature semantics. Use hybrid X25519 + ML-KEM-768 when every AirDesk-owned transport implementation has a compatible, observable implementation; retain the existing AES-256-GCM payload cipher. This ADR does not claim PQ authentication or universal PQ transport coverage.

## Additional approved remediation rulings

These choices are accepted alongside D1; their implementation remains tracked as separate M-R items:

- **D2 / ADR-009:** retain the hand-rolled journal. Make its commit point recoverable and add bounded compaction; do not introduce SQLite WAL in this tranche. Revisit only if performance acceptance fails, with any dependency change reviewed under ADR-003.
- **D3 / ADR-024:** retain the native codec fallback during rollout, but emit a typed `binding-unavailable` event and increment a diagnostic counter. Remove it only after the shared-core cutover gate is met.
- **D4 / ADR-008:** use “control token” terminology for input arbitration and reserve “grant/lease” for authorization. Rename code symbols, but keep existing wire field names until a protocol version bump.

## Consequences and open gates

- `SEC-03` is partially implemented locally: Rust verifies signed grants, the Mac app can sign v1 Ed25519 grants, daemon tests cover denial before PTY access, and the coordinator fails closed for the paired-host transport rather than minting a local lease. The authenticated grant exchange, dynamic peer registry/revocation feed, daemon issuer provisioning and helper-service lifecycle are not integrated.
- `SEC-04` provides an authenticated endpoint-to-device-id mapping for `SEC-03` to consume. The Unix socket additionally checks peer credentials and restrictive permissions.
- Rust and Swift tests cover parts of issuance and rejection, but the current local changes have not been built or tested. Full tests must prove valid end-to-end issuance, invalid signatures, expiry, replay, scope widening, unknown issuers, unauthenticated attach denial and the absence of PTY bytes on denial.
- The decision does not claim a production terminal deployment or post-quantum transport; Mac daemon/bridge wiring and physical-device qualification remain open.
