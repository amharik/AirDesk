# Cross-platform workspace delivery plan

- **Status:** Product and research work proceed in parallel under feature-specific evidence gates
- **Date:** 2026-12-06
- **Scope:** Bring the iOS, Android and a new native macOS app toward AirDesk’s local-first distributed-workspace vision
- **Related:** `docs/product/product-vision.md`, `docs/product/critical-user-journeys.md`, `docs/planning/universal-compute-fabric-research.md`, `milestones.md`

## Current platform shape

- **iOS/iPadOS:** The native iOS app hosts the Wanix desktop and provides touch, keyboard, external-display, pairing and workspace foundations. Its onboarding still presents primarily as a display/controller flow.
- **Android:** A separate Compose project with a local WebView desktop, trackpad/input, pairing and SSH foundations. It is not yet a physically qualified workspace client; pairing and workspace surfaces are still development-oriented.
- **macOS:** A native `AirDeskMac` app target and CI lane exist, with a durable local workspace home, an in-progress foreground Wanix runtime/shell lifecycle, and Mac identity plus QR/SAS pairing/revocation wiring. Trusted-peer reconnect and an explicit Mac-side grant for input into the Wanix shell are wired but unverified; workspace-command routing and sync remain unwired. Mac Catalyst remains disabled.
- **Shared foundation:** Rust `core/`, ADFP fixtures, workspace manifest/host, identity, Iroh channels and persistent-terminal work exist, but platform wiring and live-device evidence are uneven.

## Product shape

Make a **Mac-hosted local-first personal workspace** the first cross-platform realization:

- Mac is the initial durable host and local runtime provider; it owns structural workspace writes.
- iPhone/iPad and Android can control or present that workspace and expose native capabilities only through explicit platform consent and scoped authorization.
- A user can still work locally without pairing, a relay, or cloud services.
- Pairing establishes device trust, not workspace ownership. Displays and controllers do not become workspace authorities.
- Show the true runtime and recovery outcome: persisted workspace/layout, restarted shell, replayed terminal bytes, and resumed live process are different states.

The first proof journey is: open a workspace on Mac, pair an iOS or Android controller, use the desktop and a real terminal task, disconnect/background/relaunch the controller, reattach to the same workspace and task, then revoke a capability and verify that new use is denied. Add camera or user-selected file access as the first native capability only after this path is reliable.

## Platform changes

### macOS — add the host app

1. Keep the native macOS app target and CI build/test lane; qualify reused packages and APIs for macOS rather than enabling Catalyst wholesale, since current iOS source has UIKit/lifecycle assumptions.
2. Host `WorkspaceStore`/`WorkspaceHost` and the foreground Wanix WebKit shell behind a native application lifecycle. Keep the runtime owned by the host model rather than a display window; persist desired state and distinguish restart from live-process survival. Extend this into the shared runtime-provider lifecycle and PTY only after the first Mac smoke gate passes.
3. Add a native workspace/device center for create/open/resume, paired devices, capability requests, session health, recovery details and revoke actions. Start with a foreground host app; background/login launch is a later lifecycle qualification.
4. Wire device identity, pairing/SAS, Iroh session channels, capability leases and persistent-terminal replay through the shared contracts. Preserve local-only use when the network is absent.
5. Treat ScreenCaptureKit as an optional, explicit AirDesk-owned-surface presentation provider. Do not require whole-screen capture to ship the first host/controller workflow.
6. Audit every Swift package and shared-core slice for macOS architecture/API availability before target reuse; keep OS permissions, secure storage and UI native.

### iOS/iPadOS — turn the controller into a workspace client

1. Change the first-run choice from display-only setup to **Open on this device** or **Connect to a Mac workspace**; keep local Wanix preview as a one-tap path.
2. Add a workspace/session home with host identity, where workloads run, connected displays/controllers, capability permissions and truthful recovery state. Keep protocol details in diagnostics.
3. Complete the Mac-host pairing/reattach vertical slice using Keychain identity, SAS confirmation, scoped leases and Iroh terminal replay. Do not imply that transcript restoration means a live shell resumed.
4. Polish high-value controller behavior: touch/direct mode, precision trackpad, hardware keyboard/mouse capture/release, IME/text entry, orientation/viewport changes, external-display safe areas and input release on disconnect.
5. Make device contributions discoverable and consent-driven: camera and user-selected files first; unavailable, denied and revoked states must explain the next action.
6. Preserve the current local preview and recovery fallback while migrating navigation; add UI tests for new/resume, pair, background, reconnect, revoke and offline-local flows.

### Android — bring the Compose client to the same user journey

1. Replace the pairing/debug-first home surface with **Open locally**, **Connect to a workspace**, and **Resume**; keep identity, raw offers and protocol diagnostics under an advanced section.
2. Complete a real Mac-host pairing/session flow and workspace status model. Retain Android WebView presentation only as a presentation adapter, not workspace authority.
3. Add a consistent controller deck: trackpad/direct input, keyboard/IME, hardware keyboard handling, clear capture/release, orientation and viewport handling, accessibility and large-screen layouts.
4. Wire durable workspace/session state and shared-core contracts where available; do not claim sync parity until Android has a verified sync runtime and conflict/recovery path.
5. Keep camera, documents, MediaProjection and background execution behind Android runtime permissions, capability scopes and foreground-service policy. Revocation/permission loss must stop active use safely.
6. Qualify install, pairing, background survival, reconnect and process death on physical Android hardware; simulator/JVM tests alone do not establish device parity.

## Cross-platform delivery sequence

### Phase A — policy, contracts and support matrix

- Apply progressive research gates from `universal-compute-fabric-research.md`; resolve stale status references and the conflict marker in `docs/ADR.md`.
- Define advertised combinations (Mac host + iOS, Mac host + Android, local-only on each supported app) and mark browser/Cast/remote-windowing separately.
- Freeze or extend fixtures before changing workspace, pairing, input, terminal replay, capability or sync contracts. Keep Rust/core as a compatibility spine, not a reason to rewrite platform UI.

### Phase B — Mac host MVP

- Native Mac workspace hosting and the foreground bundled Wanix runtime/shell lifecycle are in progress. Mac identity, QR/SAS pairing, trusted-peer reconnect, and explicitly granted controller input into the Wanix shell are wired but unverified; workspace-command routing, persistent terminal and scoped capability authorization remain integration work.
- Exit when local use survives display-window close and workspace-store recovery, the app truthfully restarts rather than claiming process survival, pairing never grants workspace ownership, and revoked/expired access fails closed.

### Phase C — iOS-to-Mac vertical slice

- Connect, control and reattach after background/termination/network loss; terminal replay is sequence-bounded and gaps are visible; distinguish process survival from transcript replay.
- Exit with automated state/lease/replay tests and recorded physical iOS↔Mac runs, including denial/revocation and degraded-network cases.

### Phase D — Android-to-Mac parity

- Repeat the same journey and add one Android-native capability. Build parity by supported behavior, not identical UI or an unqualified cross-platform checklist.
- Exit with Android physical-device evidence, foreground/background behavior, permission denial, revoke and reconnect tests.

### Phase E — broaden the fabric selectively

- Qualify external/browser displays, higher-rate video, encrypted workspace sync, remote runtime placement and remote application windows one feature at a time.
- Keep a failed/held candidate out of that feature’s default path; it must not block already-qualified local work or other platform combinations.

## Evidence and release policy

- **Spike:** isolated; no production default or workspace authority.
- **Opt-in trial:** one reproducible scenario, typed failures, rollback/kill switch, provenance/license and threat-model review, bounded platform scope.
- **Preview:** end-to-end contract tests and real-device evidence for the advertised roles, with explicit limitations and recovery behavior.
- **General release:** full advertised-matrix qualification, privacy/security/permission review, data integrity and recovery, accessibility, performance/battery budgets, and distribution compliance.

Security, cryptographic correctness, authorization/revocation, privacy, workspace integrity, truthful recovery and licensing remain hard gates at every level. Research completion is not a prerequisite to begin an unrelated or independently qualified product slice; R6 remains the checkpoint for broad fabric adoption and major architecture commitments.

## Verification

- Keep Rust workspace/core, protocol fixture, iOS, web and Android CI green; add a macOS-native target build and UI/integration tests.
- Require contract-fixture parity for changed cross-platform wire/state behavior.
- Record real-device runs for every advertised host/controller combination, including backgrounding, process death, network interruption, recovery and capability revocation.
- Measure latency, reconnect time, battery and memory against recorded device/network baselines before setting product budgets.
- Update product copy and support matrices only after the relevant evidence tier passes.
