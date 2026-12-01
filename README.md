# AirDesk

[![iOS CI](https://github.com/amharik/AirDesk/actions/workflows/ios.yml/badge.svg)](https://github.com/amharik/AirDesk/actions/workflows/ios.yml)

AirDesk is building a distributed personal workspace. Its first implementation turns an iPhone or iPad into a controller for a macOS-style desktop running in a local Wanix WebAssembly workspace, displayed on the phone, a TV, an external display, or a Cast receiver.

The architecture is workspace-centric: the workspace is a persistent logical environment independent of devices, runtimes and display sessions. Devices contribute capabilities, runtime providers execute workloads, and display endpoints present the workspace without owning it. The current iOS app is the first implementation of that direction, not the completed fabric.

## Status

AirDesk is in active development. It builds and runs on iOS and iPadOS 17+, and the current input, desktop, terminal, and display paths are implemented. It is **not yet App Store-ready**: ADR-007 is still Proposed and the remaining Cast, external-display, performance, and distribution gates must pass first.

The active execution track is **research-first**: validate or reject the universal compute fabric before resuming product release sequencing. See the [universal compute fabric research plan](docs/planning/universal-compute-fabric-research.md). The prior five-release sequence is paused until that program's R6 decision; it remains documented in the [release roadmap](docs/planning/release-roadmap.md). On 2026-11-06 the user also directed foundational implementation of Android, identity, ADFP, browser-endpoint, sync/collaboration and remote-placement work; those changes remain behind their proposed ADRs and do not complete Release 2–5 qualification.

The target runtime baseline is WASI 0.2 worlds; WASI 0.3 is an evaluation target and WASIX is a vendor extension. WebTransport is a qualified optional browser transport, not a requirement. Browser endpoints use a single-threaded Wanix profile unless `SharedArrayBuffer` isolation is available.

| Area | Current state |
| --- | --- |
| iPhone / iPad controller | Working |
| Wanix desktop and WinBox windows | Working |
| WTerm + Ghostty terminal | Working, default |
| Remote SSH PTY | Working, opt-in |
| AirPlay / external display | Implemented |
| Google Cast receiver | Development app |
| iOS unit tests | 585 passing; 1 skipped |
| Web tests | 339 passing across 52 files |
| Android unit tests | 174 passing; precision input controller, Iroh direct pairing with QR/PIN UI and debug APK built; on-device install pending |
| iPad UI suite | Passing; 1 opt-in test skipped |
| Workspace model and orchestration | Implemented with tests |
| Device identity, protocol and local registry | Native PIN/QR-code pairing over Iroh with QR camera scanning, SAS confirmation and pending-until-SAS device trust plus known-device revoke/remove implemented; browser signaling-channel integration, capability revocation distribution and native invocation enforcement pending |
| Device capability catalog | iOS and Android advertise local capabilities; capture streaming, file transfer and remote invocation pending |
| Shared core FFI | UniFFI Swift/Kotlin bindings and a deterministic WASM module build from `core/`; iOS movement plus iOS/web workspace snapshot merge are cut over behind persisted flags with native fallback; the ADFP envelope codec is exported through the Swift/Kotlin/WASM bindings, and envelope and Android workspace snapshot merge default to shared-core whenever their binding probes pass, falling back to native with `binding-unavailable` when they do not (Android merges through the `coreSyncMergeSnapshots` binding with availability-gated cutover), and the pairing review gate was waived by the repository owner on 2026-11-30, recorded in ADR-024 (the external audit remains recommended); the iOS, Android and web ADFP envelope call sites route encode/decode through the shared core codec first and keep the native FlatBuffers path as a silent fallback |
| Cross-language conformance | Shared protocol fixtures in `protocol/fixtures/` are single-sourced and consumed by the Rust, web, iOS and Android suites; see the [cross-language conformance guide](docs/architecture/cross-language-conformance.md) |
| Browser endpoint, sync and collaboration | Loopback host service, view-only surface streaming and app wiring implemented; non-loopback transport pending |
| App Store release | Not yet |

## Features

### A real desktop, not a mock

- A macOS-style workspace with a menubar, Dock, Spotlight, desktop icons, context menus, and window controls.
- **Finder**, **Terminal**, and **Notes** share the same Wanix virtual filesystem.
- Windows are managed by WinBox behind an AirDesk-owned adapter, with focus, z-order, minimize, maximize, restore, close, drag, and resize. Movement uses a compositor transform, window bodies are containment-isolated, inactive terminal panes pause rendering, and visible windows can be arranged with BSP or ribbon tiling.
- The desktop shell is served from a loopback-only asset server with a strict Content Security Policy. Wanix, WTerm, fonts, and terminal cores do not require a runtime CDN.

### Precise remote input

- Normalized pointer movement, tap, drag, scroll, text, and key events over one native bridge.
- Pointer ballistics and trackpad-style gestures for precise control on a phone or tablet.
- On-screen keyboard deck plus optional physical keyboard and mouse capture, with a clear capture/release state.
- Long-press drag mode and window drag mode for controlling a desktop from a touch screen.
- The same normalized event stream powers the phone preview and external display, and is the basis for Cast input.

### Terminal built for real work

- **WTerm** with the **Ghostty** core is the default terminal renderer.
- The local terminal attaches to the live Wanix shell and supports selection, copy/paste, scrollback, and transcript replay after a reload.
- When the shell emits OSC 133 integration markers, WTerm groups output into semantic command blocks with exit status, copy-output and Markdown actions. Unconfirmed local input is never treated as a command and there is no automatic retry.
- Read-only agent supervision exposes live state badges and redacted command-output snapshots without prompts or credentials. Write or inject control requires an explicit `airdesk://agent/input` capability, lease and granted action, and every decision is audited without storing payload bytes.
- A legacy `wanix-term` renderer remains available as an explicit rollback path.
- **Remote SSH** replaces the local shell with a native SwiftNIO SSH PTY. The app pins the server host key, stores the password in the Keychain, and defaults to `tmux new -A -s airdesk` so reconnects attach to the same remote session.
- Terminal window resize is bridged into the shell environment. See [current state and limitations](#current-state-and-limitations) for the current boundary.

### Flexible output

- **Extended desktop** sends the workspace to an AirPlay or external display while the phone remains a controller.
- **Mirror iPhone screen** renders the desktop full-screen on the phone and lets iOS mirror the whole screen to a TV.
- A separate **CastReceiver** development app is included for Google Cast work.
- A phone preview mode keeps the desktop visible while the floating remote stays available.

### Pro runtime

- The standalone **Wanix Kernel** runtime requires a Pro entitlement.
- Pro products are wired through StoreKit 2 and the local `AirDesk.storekit` configuration for development.

## Requirements

- iPhone or iPad running **iOS / iPadOS 17 or later**.
- A Mac for building the app.
- **Xcode 16.4** or later and **XcodeGen**.
- **Rust 1.98.1** with the Apple targets used by `scripts/build-core-apple.sh` for generated shared-core bindings.
- **Node.js 22** only when changing the bundled desktop shell.
- Optional: an AirPlay receiver, external display, Cast receiver, or an SSH host for the remote terminal.

## Quick start

AirDesk is currently built from source.

```bash
brew install xcodegen
git clone git@github.com:amharik/AirDesk.git
cd AirDesk
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
./scripts/build-core-apple.sh
xcodegen generate
open AirDesk.xcodeproj
```

In Xcode, select the **AirDesk** scheme, choose your development team under Signing & Capabilities, select an iPhone or iPad, and run.

To build and test on a simulator without signing:

```bash
./scripts/ci-ios.sh
```

Override the default simulator with an Xcode destination:

```bash
AIRDESK_DESTINATION='platform=iOS Simulator,name=iPad Pro 11-inch (M4)' ./scripts/ci-ios.sh
```

## Using AirDesk

1. Launch AirDesk on your iPhone or iPad.
2. Choose the **Wanix Desktop** runtime and connect. A demo session is available for trying the interface without a second device.
3. Send the desktop to a display with AirPlay, an external display, or a Cast receiver.
4. Open **Preview Desktop** to use the workspace on the phone. Use the floating remote for pointer, keyboard, and window actions.
5. Use **Session → Remote Terminal** in Settings to point the terminal at an SSH host instead of the local Wanix shell.

### Remote terminal setup

Remote SSH is opt-in and uses the native SSH stack, not the web shell.

- Host, port, username, password, and pinned host key are entered in Settings.
- The default startup command is `tmux new -A -s airdesk`.
- Applying new settings restarts an open Terminal window so the new transport takes effect immediately.
- Turning the feature off returns the Terminal to the local Wanix shell.

## Runtime modes

| Mode | What it is | Access |
| --- | --- | --- |
| **Wanix Desktop** | Default local desktop with the embedded Wanix namespace | Free |
| **Wanix Kernel** | Standalone live Wanix kernel surface | Pro |

## Current state and limitations

- ADR-007 (WinBox + WTerm) is **Proposed**. WinBox parity, WTerm conformance, and hardware qualification gates remain.
- Hardware and release gates still pending: Cast parity, external-display and safe-area behavior, 60 FPS at 1080p, signed offline install, Xcode 26 Cast SDK, and category-D parity.
- Terminal resize currently updates `COLUMNS` and `LINES` for subsequent shell commands. A running full-screen program does not receive a true PTY resize yet; that remains blocked on an upstream Wanix/`rc` change. Rotating the device alone does not resize the floating terminal window.
- Transcript replay restores terminal text after a reload, but the Wanix shell process still restarts. `core/airdeskd` now provides a persistent PTY, bounded sequence replay, multi-client attach and local lease checks over an additive ADFP terminal payload. A native `PersistentTerminalSession` and OSC 133 command timeline model attach-after-ack replay, gap detection and command-record handoff, but no SSH/Iroh/WebSocket transport is deployed and the model is not yet wired into the terminal controllers or web bridge. Live process resumption, physical second-device handoff and byte-exact reconnect over a deployed transport are not claimed.
- The real OpenSSH smoke test is opt-in because it needs a reachable SSH host and throwaway credentials. The default UI suite uses an in-process fixture.
- The workspace store, `WorkspaceOrchestrator`, workspace host handoff/degraded mode, runtime provider registry, local device registry and iOS/Android capability catalogs are implemented with tests. Browser-side COSE_Sign1 capability grants, bounded delegation, scoped leases, `cnf` proof-of-possession, signed monotonic revocation snapshots and provider-side request authorization exist; revocation distribution, native invocation enforcement, browser signaling deployment, capture streaming, file transfer, remote invocation and production network transports are not.
- Encrypted workspace sync envelopes have matching browser and iOS AES-GCM/HKDF implementations, and native sync reuses the existing Iroh reliable connection through a dedicated `.sync` channel with a persistent outbox, per-sender replay guards, LWW/append-log/manual merge, and a controller that applies merged manifests through the workspace host; AppEnvironment now loads a keychain-backed workspace key and wires the runtime into Iroh when present; the native AD-PAIR-1 key schedule derives workspace sync keys from pairing transport keys, and a paired host now grants its current workspace key plus rotates it on revocation with replay/gap/issuer checks; native SPAKE2+ reproduces the RFC 9383 vector through an isolated audited OpenSSL P-256 adapter; native scrypt registration matches the browser `w0`/`w1` profile; and a native pairing session reproduces the browser transcript, SAS, signatures and session-key fixture. PIN/QR-code pairing now runs over a dedicated Iroh `.pairing` channel using an `iroh-endpoint` binding, shows a copyable code/QR image, records peers as pending and promotes them to trusted only after SAS, requires both users to enter the six-digit SAS, and activates workspace sync from the resulting transport key. The controller can scan the host QR code in-app; native and browser peers now derive the workspace sync key automatically from the pairing transport key after SAS; browser exporter/certificate binding construction exists, while real transport integration remains pending.
- The browser endpoint is a presentation endpoint. Its loopback client/state/policy, real WebSocket transport, Swift host service, handshake/registration tests, bundled display page, single-threaded page profile, generation-safe reconnect takeover, one-second JPEG workspace-surface streaming and app wiring exist, including a settings toggle, scoped display link and diagnostics; the browser remains view-only and is not the workspace authority. See the [AD-PAIR-1](docs/protocols/ad-pair-1.md) and [browser endpoint](docs/protocols/browser-endpoint.md) notes.
- The Android controller/display baseline builds and passes unit tests. It now has browser-compatible AD-PAIR-1 scrypt password registration, `ADPAIR1:` PIN/QR-secret challenge envelopes with validation and PIN attempt limiting, an RFC 9383 SPAKE2+ primitive/session, the `adpair-wire` v1 codec, a headless coordinator, a transport-agnostic wire session, a raw P-256 ECDSA signing adapter, and direct pairing over an encrypted Iroh endpoint with `iroh-endpoint` binding, SAS confirmation and no relay dependency. The binary WebSocket transport with SHA-256 certificate pinning remains as a fallback. On-device pairing is available from the Connect tab with QR-image display, six-digit PIN hosting, camera scanning and QR/PIN controller entry. It has not been installed on a physical device, and its presentation and protocol paths are not yet release-qualified.
- The web identity layer has the AD-PAIR-1 transcript, signature/binding checks, SAS, HKDF key schedule, an interactive RFC 9383 P-256 SPAKE2+ session validated against the RFC vector, an scrypt password PBKDF for `w0`/`w1` registration, QR/PIN code envelopes with attempt limiting and QR-secret challenges. Native SPAKE2+, scrypt registration, the AD-PAIR-1 transcript/session, QR/PIN challenge envelopes, coordinator and live Iroh pairing now match the browser fixtures; the native settings flow uses an `iroh-endpoint` binding; browser exporter and DTLS certificate binding helpers exist, and the WebRTC link helper now handles offer/answer, ICE, data-channel open state and host-fingerprint binding; a concrete WebSocket signaling channel now exists; a deployed signaling service and real transport acquisition remain pending.

## Architecture at a glance

The target architecture separates the persistent workspace from the devices, runtimes and display sessions that realize it.

```mermaid
flowchart TB
  Workspace["Persistent workspace<br/>desired state"]
  Orchestrator["WorkspaceOrchestrator"]
  Session["SessionCoordinator"]
  Registry["Device and capability registry"]
  Runtime["Runtime providers<br/>native · Wanix · browser · remote"]
  Agents["Native device agents<br/>capabilities and permissions"]
  Displays["Display endpoints<br/>native · browser · TV"]

  Workspace --> Orchestrator
  Orchestrator --> Session
  Orchestrator --> Registry
  Orchestrator --> Runtime
  Registry <--> Agents
  Session <--> Displays
```

The workspace owns identity and desired state. The orchestrator resolves devices, capabilities and runtime providers, while the session coordinator manages controller attachment and presentation sessions. Neither a runtime provider nor a display endpoint becomes the workspace authority.

The current iOS implementation still centers on a `RuntimeBridge`, WKWebView desktop shell and local Wanix namespace. The phone sends normalized input through one bridge, and a native loopback asset server provides cross-origin isolation. See [ADR-001](docs/adr/001-multi-runtime-architecture.md), [ADR-005](docs/adr/005-display-and-transport.md), [ADR-007](docs/adr/007-winbox-and-wterm.md), [ADR-008](docs/adr/008-input-and-control-protocol.md), [ADR-016](docs/adr/016-workspace-domain-model-and-authority.md) and [ADR-017](docs/adr/017-workspace-orchestration-and-runtime-providers.md).

The browser endpoint is part of Release 3. It uses a local host agent and direct data connections but remains a presentation endpoint; see [ADR-014](docs/adr/014-browser-endpoint-topology.md), the [system overview](docs/architecture/system-overview.md) and the [release roadmap](docs/planning/release-roadmap.md).

Runtime, device and persistence boundaries are detailed in the [runtime architecture](docs/architecture/runtime-architecture.md), [device agent architecture](docs/architecture/device-agent-architecture.md) and [persistence and recovery](docs/architecture/persistence-and-recovery.md). Transport and version negotiation are in the [transport mapping](docs/protocols/transport-mapping.md) and [protocol versioning](docs/protocols/protocol-versioning.md) docs.

## Development

### Project layout

```text
AirDesk/
  App/                 App entry, routing, lifecycle
  Features/            Welcome, pairing, remote, keyboard, settings
  Session/             Session state machine and coordinator
  Display/             WKWebView surface and external display scenes
  Runtime/             Wanix runtime adapter and provider registry
  Input/               Input schema, dispatcher, pointer ballistics
  Identity/            Device identity, registry, pairing offers
  Capabilities/        Local device capability catalog and status providers
  Web/                 Swift-to-JavaScript bridge, loopback asset and browser endpoint hosts
  Security/            Origin and navigation policy
  Store/               StoreKit 2 entitlement manager
  Resources/
    DesktopShell/      index.html, desktop.js, apps.js, shell.css, bundled assets
AirDeskTests/          Unit tests
AirDeskUITests/        UI and device tests
CastReceiver/          Google Cast receiver development app
android/               Kotlin/Compose controller and display baseline
scripts/               Build, CI, simulator, and smoke-test helpers
protocol/              FlatBuffers schema and language bindings
docs/product/          Product vision, principles and roadmap
docs/architecture/     Workspace, device, runtime and security architecture
docs/protocols/        ADFP module and transport documentation
docs/adr/              Architecture decision records
docs/planning/         Release roadmap and implementation plan
project.yml            XcodeGen project definition
```

### Desktop shell

The shell source lives in `web/src`; generated bundles are committed under `AirDesk/Resources/DesktopShell`.

```bash
cd web
npm ci
npm run check
npm run build
```

`npm run check` runs TypeScript, lint, tests, a committed-bundle freshness check, and the license policy. `npm run sbom` writes `web/build/sbom.cdx.json`. Bundled third-party notices live under `third_party/`.

### Protocol bindings

`protocol/airdesk.fbs` is the source of truth for input and control messages. Install `flatc` 25.12.19, then regenerate the checked-in Swift, TypeScript, Rust and Kotlin bindings:

```bash
./protocol/generate.sh
./protocol/check.sh
cd web && npm run check
cargo test --manifest-path core/Cargo.toml --workspace
```

### Tests and CI

- `AirDeskTests`: 578 unit tests covering input, one-tap onboarding route recommendation with advanced display fallback, host-only window projection identity/surface lifecycle, the shared one-euro pointer filter with fixture-matched high-speed tracking and jitter attenuation, display-rate local cursor rendering with out-of-band shape/hotspot metadata and host-cursor suppression, capability/lease-gated context-mode semantic controls with OSC 133 terminal state parsing, read-only agent supervision badges with capability/lease/action authorization and payload-free audit, non-blocking continuity pill with direct/relay path, latency and capability status plus semantic-only haptics, runtime routing, SSH PTY, reconnect, terminal messages, persistent-terminal ADFP framing with bounded sequence replay, attach-after-ack command-record replay and handoff, identity, capabilities, native signed capability grants with root/delegation/attenuation checks, lease issuance/expiry/revocation, proof-of-possession and invocation audit, the native capability registry, canonical discovery records and the runtime Bonjour browser/publisher adapter, the typed ADFP resource RPC client/server with all opcodes, lease-scoped fid lifecycle, path/symlink confinement and chunked transfer, workspace host handoff/degraded mode, browser endpoint hosting, surface broadcasting and service lifecycle, generation-safe display reconnect, Iroh sync-channel and pairing-peer routing, browser-compatible AES-GCM workspace sync envelopes, persistent sync outbox and replay guards, shared-core LWW/append-log/manual merge with manifest-to-host application, keychain-backed sync runtime wiring, the browser-compatible AD-PAIR-1 key schedule, the RFC 9383 native SPAKE2+ vector via audited OpenSSL P-256 group operations, browser-compatible native scrypt password registration, the native AD-PAIR-1 transcript/signature/session-key fixture, native QR/PIN challenge envelopes with PIN attempt limiting, a headless initiator/responder pairing coordinator, live PIN/QR pairing over the Iroh `.pairing` channel with `iroh-endpoint` binding, SAS-gated activation, pending-until-SAS device-registry trust and Settings revoke/remove actions, loopback asset isolation headers, bundled display links and entitlements.
- `web/test`: 333 tests covering the desktop shell with transform-only WinBox movement, title-bar double-click zoom, host-only window projection identity/surface lifecycle, BSP/ribbon tiling, containment and paused inactive terminal panes, OSC 133 semantic command blocks with exit aura/copy/Markdown controls and unconfirmed-input safety, read-only agent supervision with redacted snapshots, capability-gated write/inject audit and agent badges, the terminal transcript path, protocol, the shared one-euro pointer filter, the ADFP resource RPC surface (`Attach` through `Wstat` and `Qid` tuples), browser identity/pairing, automatic pairing-derived sync keys, the AD-PAIR-1 pairing-wire codec and headless browser pairing coordinator and transport-agnostic live pairing session, pending-until-SAS browser registry trust, DTLS SDP fingerprint binding, WebRTC offer/answer and ICE link setup, WebSocket signaling-channel relay, and WebSocket/RTC data-channel pairing transports, TLS exporter, DTLS certificate-hash and WebTransport server-certificate-hash binding helpers, the RFC 9383 SPAKE2+ vector, interactive session, scrypt password registration, QR/PIN envelopes and attempt limiting, COSE_Sign1 grants, leases, lease invalidation, proof-of-possession, revocation snapshots, validated capability registry with revocation propagation and provider authorization, endpoint policy, the real WebSocket transport, presentation page/reconnect UX, single-threaded page startup, surface-frame rendering and validation, surface-frame liveliness and stall reporting, surface-frame pacing and skipped-frame diagnostics, sync conflict corpus/collaboration, remote placement, the flag-gated shared-core movement/sync WASM adapters and the cross-language sync-merge conformance suite against the shared operation fixture, plus the core-codec envelope routing tests for the web call sites.
- `android/app/src/test`: 206 Kotlin unit tests covering identity, host-only window projection identity/surface lifecycle, pairing, AD-PAIR-1 password registration, PIN/QR challenge envelopes, the RFC 9383 SPAKE2+ vector/session, browser-fixture transcript/key conformance, `adpair-wire` codec, coordinator and transport-agnostic wire session, raw P-256 ECDSA signatures, Iroh frame encoding, binary WebSocket transport and certificate pinning, capabilities, presentation and canonical ADFP integration, the core-first workspace sync merge runtime and sealed sync-envelope codec/outbox/transport/coordinator validated against the shared `envelope-v1` fixture, the workspace sync manager app wiring, the pairing-derived workspace sync key bootstrap, and the canonical-JSON ADFP envelope core bridge with core-only Input/Control paths, plus packed movement, 120 Hz local cursor coalescing, input-lease arbitration, revocation/expiry cancellation and stuck-button release.
- `protocol/rust`: 1 compatibility test verifying that the legacy crate re-exports the shared core codecs and generated FlatBuffers module.
- `core/` workspace: 59 tests across `airdesk-core`, `airdesk-protocol`, `airdesk-pairing`, `airdesk-sync`, `airdesk-ffi` and `airdesk-wasm`, including the moved packed/movement bytes, ADFP envelope fixtures, resource compound/blob bounds, the shared one-euro filter, the AD-PAIR-1 transcript/SAS/HKDF/scrypt fixture, operation-log merge/replay and the FFI/WASM sync exports.
- `core/airdeskd`: 8 tests covering ADFP terminal framing, bounded replay/truncation, multi-client attach, reconnect sequence, lease denial/revocation/expiry, operation authorization, Unix-socket framing and a real `/bin/sh` PTY byte tee.
- `AirDeskUITests`: controller and desktop flows, terminal typing, resize, transcript replay, remote SSH, and WinBox lifecycle.
- `.github/workflows/ios.yml` runs the CI-equivalent checks on macOS through `scripts/ci-ios.sh`, plus a dedicated UI-test matrix job (`scripts/ci-ios-uitests.sh`) that runs `AirDeskUITests` on iPhone and iPad simulator destinations with `workflow_dispatch` and path-filtered triggers.
- `.github/workflows/android.yml` and `.github/workflows/desktop-shell.yml` also run on `protocol/fixtures/**` changes, and all workflows support `workflow_dispatch`.

For a real OpenSSH smoke test on a Mac with `sshd` and Xcode:

```bash
scripts/real-ssh-smoke.sh
```

## Security and privacy

- The desktop asset server binds to loopback and enforces COOP/COEP and a strict CSP.
- No runtime CDN is required for Wanix, WTerm, fonts, or terminal cores.
- Remote SSH uses the native SwiftNIO stack with a pinned OpenSSH host key.
- Device identity keys are generated on-device and stored in the Keychain on iOS and the Android Keystore on Android. Pairing offers and device IDs are public; private keys are never logged or committed.
- The browser implements the AD-PAIR-1 transcript, transcript signatures, required channel binding, SAS, HKDF key schedule, an interactive RFC 9383 P-256 SPAKE2+ prover/verifier session validated against the RFC vector, an scrypt password PBKDF for registration, QR/PIN challenge envelopes with attempt limiting, and CBOR/COSE_Sign1 capability grants with bounded delegation, scoped leases, `cnf` proof-of-possession, signed revocation snapshots and provider-side request authorization. Native SPAKE2+ now matches the RFC vector through an isolated OpenSSL 3.6.5 P-256 adapter admitted by ADR-022, native scrypt registration under ADR-023 matches the browser profile, a native AD-PAIR-1 session reproduces the browser transcript, SAS, signature-verification and session-key fixture, native `ADPAIR1:` PIN/QR-secret envelopes match the browser challenge flow and PIN attempt guard, live native pairing runs over Iroh with SAS confirmation, pending-until-SAS device trust, in-app QR scanning, and CryptoKit remains the source for hashing/HKDF/HMAC. Concrete browser signaling transport and certificate/exporter acquisition, revocation distribution and native invocation enforcement are not implemented yet; a WebRTC link helper performs offer/answer, ICE and host-fingerprint binding; native and browser peers now derive workspace sync keys automatically from the pairing transport key after SAS; `iroh-endpoint` is a native-native binding extension, so do not treat current pairing-offer validation as a completed cross-platform trust protocol.
- The browser endpoint host binds IPv4 loopback, requires a scoped token and exact loopback origin, rejects expired/duplicate credentials and never grants workspace write authority; surface frames are view-only JPEG snapshots and are not accepted as input.
- Passwords are stored in the device Keychain. SSH credentials and private keys are not bundled into the web shell or committed to the repository.
- The `airdeskTerminal` bridge carries only PTY input, output, resize, and lifecycle messages.

## Documentation

- [ADR-001: Multi-runtime architecture](docs/adr/001-multi-runtime-architecture.md)
- [ADR-002: Gesture libraries and TypeScript](docs/adr/002-gesture-libraries-and-typescript.md)
- [ADR-003: Dependency admission and licensing](docs/adr/003-dependency-admission-and-licensing.md)
- [ADR-004: Runtime and execution baseline](docs/adr/004-runtime-and-execution-baseline.md)
- [ADR-005: Display and transport](docs/adr/005-display-and-transport.md)
- [ADR-006: Remote windowing](docs/adr/006-remote-windowing.md)
- [ADR-007: WinBox and WTerm](docs/adr/007-winbox-and-wterm.md)
- [ADR-008: Input and control protocol](docs/adr/008-input-and-control-protocol.md)
- [ADR-009: Workspace persistence and recovery](docs/adr/009-workspace-persistence-and-recovery.md)
- [ADR-010: AirDesk Fabric Protocol](docs/adr/010-airdesk-fabric-protocol.md)
- [ADR-011: Device identity, discovery and pairing](docs/adr/011-device-identity-discovery-pairing.md)
- [ADR-012: Capability advertisement and authorization](docs/adr/012-capability-advertisement-and-authorization.md)
- [ADR-013: Multi-transport and connectivity](docs/adr/013-multi-transport-and-connectivity.md)
- [ADR-014: Browser endpoint topology](docs/adr/014-browser-endpoint-topology.md)
- [ADR-015: Session ownership and multi-controller](docs/adr/015-session-ownership-and-multi-controller.md)
- [ADR-016: Workspace domain model and authority](docs/adr/016-workspace-domain-model-and-authority.md)
- [ADR-017: Workspace orchestration and runtime providers](docs/adr/017-workspace-orchestration-and-runtime-providers.md)
- [ADR-018: Native device agents and capability host ABI](docs/adr/018-native-device-agents-and-capability-host-abi.md)
- [ADR-019: Application model and lifecycle](docs/adr/019-application-model-and-lifecycle.md)
- [ADR-020: Workspace host role and authority handoff](docs/adr/020-workspace-host-role-and-authority-handoff.md)
- [Universal compute fabric research plan](docs/planning/universal-compute-fabric-research.md)
- [ADR index](docs/adr/README.md)
- [Product vision](docs/product/product-vision.md)
- [Product principles](docs/product/product-principles.md)
- [Product roadmap](docs/product/product-roadmap.md)
- [System overview](docs/architecture/system-overview.md)
- [Workspace domain model](docs/architecture/workspace-domain-model.md)
- [Workspace orchestration](docs/architecture/workspace-orchestration.md)
- [Device fabric](docs/architecture/device-fabric.md)
- [Device agent architecture](docs/architecture/device-agent-architecture.md)
- [Runtime architecture](docs/architecture/runtime-architecture.md)
- [Application model](docs/architecture/application-model.md)
- [Capability model](docs/architecture/capability-model.md)
- [Persistence and recovery](docs/architecture/persistence-and-recovery.md)
- [Security model](docs/architecture/security-model.md)
- [Deployment topologies](docs/architecture/deployment-topologies.md)
- [ADFP overview](docs/protocols/adfp-overview.md)
- [AD-RUNTIME](docs/protocols/ad-runtime.md)
- [AD-RESOURCE](docs/protocols/ad-resource.md)
- [AD-PAIR-1 transcript and key schedule](docs/protocols/ad-pair-1.md)
- [Browser endpoint host protocol](docs/protocols/browser-endpoint.md)
- [Protocol versioning](docs/protocols/protocol-versioning.md)
- [Transport mapping](docs/protocols/transport-mapping.md)
- [Release roadmap](docs/planning/release-roadmap.md)
- [Workspace Fabric plan](docs/planning/workspace-fabric-plan.md)

## License

No license file is currently included in this repository. All rights are reserved unless a license is added.
