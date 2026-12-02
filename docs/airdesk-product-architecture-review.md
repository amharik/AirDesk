# AirDesk: Vision, Product, and Architecture

**Status:** External review draft  
**Snapshot date:** 2026-11-18  
**Scope:** Product vision, user-facing features, target architecture, current implementation, qualification status, and open questions.

> AirDesk is in active development. It runs on iOS/iPadOS 17+ and has working desktop, input, terminal, display, identity, and foundational fabric components. It is not App Store-ready. Several fabric decisions remain `Proposed`, and product release sequencing is paused pending the universal compute fabric research decision.

---

## 1. Executive summary

AirDesk is building a **distributed personal workspace**: one persistent logical computing environment assembled from the devices a person already owns.

It is not an operating system, a conventional remote-desktop client, or a cloud workspace. The workspace owns identity, desired state, applications, layout, and recovery. Devices contribute capabilities, runtimes execute workloads, and display endpoints present the workspace without becoming its authority.

The first implementation turns an iPhone or iPad into a controller for a macOS-style desktop running locally in a bundled Wanix WebAssembly workspace inside a `WKWebView`. The same work is laying foundations for a broader fabric: native device agents, explicit capabilities and leases, a versioned fabric protocol, direct peer transport, browser and TV presentation endpoints, remote execution, and eventually collaboration.

The product strategy is deliberately staged:

1. Make a personal workspace coherent and recoverable on one device.
2. Let a second device contribute an authorized capability.
3. Present the workspace on native, browser, TV, and external displays.
4. Place workloads on other devices with explicit authorization.
5. Add intent-driven operations and collaboration only after the authority and trust model is proven.

The central review question is not whether the long-term fabric is desirable. It is whether the staged path is credible, which parts must be narrowed or cut, and what evidence is required before expanding from a useful single-device workspace into a multi-device platform.

---

## 2. Vision

### 2.1 The product thesis

A person's computing environment should not be trapped inside one device, one operating system, one display, or one vendor account.

AirDesk treats the **workspace** as the durable object. Devices are interchangeable contributors of screens, input, storage, compute, sensors, and native platform integration. A phone can be a controller, a tablet can be a display, a TV can be a presentation surface, a Mac can provide execution capacity, and a browser can be a guest display endpoint. None of those devices becomes the owner of the workspace merely by participating.

The vision is a software layer that coordinates:

- applications and workloads;
- input and control;
- displays and presentation;
- storage, files, and documents;
- native device capabilities;
- runtime execution and placement;
- identity, trust, authorization, and recovery.

It should work locally, without cloud connectivity, and remain understandable when parts of the environment are unavailable.

### 2.2 What AirDesk is

- A persistent personal workspace that survives display, device, and runtime changes.
- A coordination layer for heterogeneous devices and operating systems.
- A capability fabric in which devices expose explicit, scoped authority rather than wholesale access.
- A presentation system whose displays are replaceable.
- A local-first system that can operate without a mandatory cloud coordinator.
- A staged platform that begins with a useful single-device product.

### 2.3 What AirDesk is not

- A universal operating system.
- A remote-desktop client whose default product is streaming one machine's screen.
- A cloud workspace that requires a coordinator for local use.
- A multi-user collaboration product in its first releases.
- A system that requires Wanix on every device.
- A system that treats device pairing as workspace ownership.
- A system that hides failure behind silent fallback.

### 2.4 Success condition

> A user can open a workspace, use applications, disconnect a display or device, reconnect elsewhere, and recover the same logical workspace without losing its identity or desired state.

### 2.5 Positioning and differentiation

Apple Continuity is the closest consumer reference: Universal Control, Sidecar, and Continuity Camera each solve one bounded cross-device job without merging the operating systems. AirDesk adopts that bounded-job discipline but aims for an open, heterogeneous equivalent:

- works across vendors and operating systems;
- does not require an Apple account or a single-vendor ecosystem;
- keeps the workspace independent of the current display or device;
- exposes protocol and capability boundaries that third parties can implement;
- allows native execution and portable WASI/Wanix execution to coexist.

The differentiation is architectural, not merely visual: **workspace authority is separate from execution, presentation, and device trust**.

### 2.6 Product principles

1. **Workspace first.** The persistent environment matters more than the device realizing it.
2. **Local first.** The workspace remains usable without cloud connectivity or cross-device sync.
3. **Native capability, not native replacement.** Use each platform's permissions, security, and native integration.
4. **Wanix where it fits.** Wanix is the preferred portable runtime, not a universal requirement.
5. **Presentation is replaceable.** A display presents a workspace; it does not own it.
6. **Explicit placement.** Remote execution is a deliberate choice, not a hidden consequence of connecting a display.
7. **Permission is not availability.** Advertising a capability does not grant access to it.
8. **Trust is not collaboration.** Pairing does not make a device a workspace owner or collaborator.
9. **Multiple controllers, one workspace.** Several devices may control one workspace without creating multiple owners.
10. **Truthful recovery.** Report what was restored, restarted, reconnected, or lost.
11. **No premature distribution.** Do not add CRDTs, a general scheduler, or cloud sync before the local workspace is dependable.
12. **Fail closed.** Unsupported versions, unauthorized operations, and invalid state produce typed errors, not silent fallbacks.
13. **Standards first, vendor extensions second.** Target WASI 0.2 worlds and qualified web standards; admit vendor extensions only for named workloads.
14. **Degrade explicitly.** If `SharedArrayBuffer`, WebTransport, a WASI world, or a remote protocol is unavailable, select the documented fallback and report it.

---

## 3. Product

### 3.1 Target user and initial market

The initial market is an individual who wants a coherent personal workspace across a phone, tablet, display, and optionally a Mac or TV. The first useful product is a stable workspace on a single device. The device fabric follows only after that workspace is coherent, recoverable, and independent of a display session.

Primary early jobs:

- control a real desktop workspace from a phone or tablet;
- move the workspace between private and shared displays;
- use a terminal and files in the same environment;
- keep work recoverable when a display or runtime disconnects;
- connect another personal device without handing it unrestricted access;
- retain local operation when the network or cloud is unavailable.

### 3.2 Product experience

The current experience centers on a macOS-style desktop:

- a menubar, Dock, Spotlight, desktop icons, context menus, and window controls;
- Finder, Terminal, and Notes sharing one virtual filesystem;
- WinBox-managed windows with focus, z-order, minimize, maximize, restore, close, drag, resize, and tiling;
- a full-screen phone/tablet preview with direct-touch, pointer, precision-trackpad, and keyboard controls;
- optional external display, AirPlay, mirroring, and browser presentation;
- a terminal that can attach to the local Wanix shell or an authenticated remote SSH PTY.

### 3.3 Features available today

These features are implemented and working, though not all are release-qualified.

#### Desktop workspace

- Real desktop shell rather than a static mock.
- macOS-style menu bar, Dock, Spotlight, desktop icons, and context menus.
- Finder, Terminal, and Notes backed by the Wanix virtual filesystem.
- WinBox window lifecycle and layout behind an AirDesk-owned adapter.
- BSP and ribbon-style window tiling.
- Transform-only window movement, containment-isolated window bodies, and paused rendering for inactive terminals.
- Bundled shell assets served from a loopback-only asset server with strict CSP and cross-origin isolation headers.
- No runtime CDN requirement for Wanix, WTerm, fonts, or terminal cores.

#### Input and control

- One normalized native input path for pointer movement, tap, drag, scroll, text, and key events.
- Pointer ballistics and one-euro filtering for precise touch control.
- Full-screen preview on iPhone and iPad.
- Direct-touch mode: tap to click, drag to move, hold-and-drag to drag, two-finger scroll, and two-finger right-click.
- Pointer mode with relative movement and explicit clicks.
- Optional precision trackpad.
- On-screen keyboard deck and optional physical keyboard/mouse capture.
- Clear capture and release state for native input.
- Long-press drag and window-drag interaction for touch screens.
- The same normalized event path feeds the phone preview and display presentation, and is the basis for future Cast input.

#### Terminal

- WTerm renderer with the Ghostty WASM core as the default terminal.
- Selection, copy/paste, scrollback, and transcript replay.
- OSC 133 semantic command blocks when the shell emits integration markers, including exit status, copy-output, and Markdown actions.
- Unconfirmed local input is never treated as a command, and there is no automatic retry.
- Read-only agent supervision with live state and redacted output snapshots.
- Capability-gated write/inject operations with lease checks and payload-free audit.
- Remote SSH option using a native SwiftNIO SSH PTY.
- Pinned server host key, Keychain-backed password, and a default `tmux new -A -s airdesk` startup command for reattachment.
- Persistent PTY daemon foundations with bounded replay, multi-client attach, and local lease checks.

#### Output and presentation

- Extended desktop to AirPlay or an external display while the phone remains a controller.
- Full-screen desktop preview on the phone.
- iPhone screen mirroring as a fallback path to a TV.
- View-only browser presentation endpoint over loopback with scoped tokens and origin checks.
- Google Cast development receiver app; Cast is not yet release-qualified.

#### Runtime and workspace

- Local Wanix Desktop runtime included by default.
- Optional Pro `Wanix Kernel` runtime through StoreKit 2 entitlements.
- Workspace manifest, schema versioning, desired/observed state separation, store, orchestration, and recovery model implemented with tests.
- Device-local persistence and truthful recovery reporting.
- Runtime provider registry with native, Wanix, browser, and remote provider roles.
- Workspace host handoff and degraded-mode foundations.

#### Identity, trust, and pairing

- Device identity keys generated on-device and stored in Keychain or Android Keystore.
- PIN and QR pairing using RFC 9383 SPAKE2+ over P-256.
- SAS confirmation before trust is granted.
- Native-native pairing over a direct Iroh channel.
- Pending-until-SAS device registry trust.
- Known-device revoke/remove actions.
- Workspace sync key derived from the pairing transport key after SAS.
- Browser-compatible AD-PAIR-1 transcript, signatures, and key schedule.
- Native scrypt password registration and SPAKE2+ verified against RFC/browser fixtures.

#### Fabric foundations

- ADFP FlatBuffers schema with generated Swift, TypeScript, Rust, and Kotlin bindings.
- Versioned protocol surfaces and baseline conformance checks.
- Device identity, discovery, pairing, capability, display, sync, and group payload foundations.
- Capability descriptors, scoped leases, signed grant chains, revocation snapshots, and proof-of-possession in the browser path.
- Native and Android capability catalogs.
- Direct Iroh transport for native peers; WebSocket for the browser endpoint.
- Android controller/display baseline with pairing and input foundations.
- Shared Rust core with UniFFI and WASM exports, feature-flagged cutover, and native fallback.

### 3.4 Features with foundations but incomplete qualification

- Capability revocation distribution and native invocation enforcement.
- Cross-device encrypted workspace synchronization.
- Remote execution and remote application placement.
- Production browser endpoint transport and presentation page.
- Capture streaming, file transfer, and remote capability invocation.
- Persistent terminal transport over SSH/Iroh/WebSocket.
- Android on-device installation and release qualification.
- Google Cast hardware qualification.
- External display safe-area, rotation, and 1080p/60 FPS qualification.
- App Store distribution readiness.

### 3.5 Planned product stages

| Release | Objective | Exit condition |
| --- | --- | --- |
| **1. Stable personal workspace** | Make AirDesk coherent on one device | Workspace, apps, and layout survive shell/display close and recover truthfully |
| **2. Personal device fabric** | Let a paired device contribute an authorized capability | A device provides a scoped capability; workspace survives its disconnect |
| **3. Universal display endpoints** | Present beyond the host device | Native, browser, TV, and external displays present without owning the workspace |
| **4. Distributed execution** | Run workloads on the best available device | Explicit, authorized, recoverable remote placement |
| **5. Intent and collaboration** | Operate and share at a higher level | Authenticated users, roles, revocation, audit, and shared-document conflict semantics |

The release sequence is currently paused while the universal compute fabric is evaluated. Foundational implementation continues behind proposed decisions, but that does not promote those decisions or complete release gates.

### 3.6 Non-goals for early releases

- A cloud-hosted canonical workspace.
- Transparent remote execution.
- Multi-tenant coordination.
- Browser-hosted workspace authority.
- Distributed consensus or a general scheduler.
- Workspace-wide CRDTs.
- Multi-user collaboration inferred from device pairing.

---

## 4. Architecture

### 4.1 Design goals

1. Keep workspace identity and desired state independent of devices, runtimes, and displays.
2. Make display sessions and runtime execution replaceable.
3. Preserve local-first operation and truthful recovery.
4. Enforce explicit, scoped authorization for sensitive capabilities.
5. Allow native execution and portable execution to coexist.
6. Separate control, data, and presentation planes.
7. Fail closed on incompatible versions, missing authority, or unsupported placement.
8. Keep the protocol transport-neutral and independently versioned from transports.
9. Avoid claiming more restoration or portability than actually occurred.
10. Introduce distribution only after local correctness is demonstrated.

### 4.2 Conceptual model

```text
Workspace
  -> Orchestration
    -> Devices, capabilities, and runtime providers
      -> Applications and presentation
```

- **Workspace:** the persistent logical environment; identity, manifest, layout, preferences, application definitions, execution bindings, resources, recovery state, and optional sync state.
- **Orchestration:** resolves devices and capabilities, selects runtimes and placement, reconciles desired and observed state, and coordinates recovery.
- **Devices:** contribute hardware, native functionality, execution resources, input, and displays.
- **Runtime providers:** execute applications and workloads.
- **Presentation:** composes and renders the workspace on a display endpoint.
- **Sessions:** connect controllers and displays to an active realization without owning the workspace.

### 4.3 Domains and responsibilities

| Domain | Responsibility | Must not become |
| --- | --- | --- |
| **Workspace** | Persistent identity, manifest, desired state, layout, preferences, recovery | A VM, framebuffer, runtime process, or display session |
| **Device fabric** | Device participation, native agents, capabilities, permissions, health | Workspace owner |
| **Runtime** | Execute applications and workloads through providers | Workspace authority or persistence |
| **Presentation** | Render windows, layout, cursor, and display-specific adaptation | Canonical workspace store |
| **Orchestration** | Workspace lifecycle, placement, reconciliation, recovery | OS or arbitrary workload executor |
| **Identity/security** | Device identity, user identity, pairing, trust, grants, leases, revocation, audit | Collaboration by implication |

### 4.4 Authority model

Authority is split by duty rather than concentrated in a coordinator.

| Authority | Owner | Notes |
| --- | --- | --- |
| Workspace identity and desired state | Workspace model | Stable across devices and sessions |
| Manifest commits and structural sequencing | Workspace host | Single writer; contiguous `workspace_seq` |
| Durable journal and checkpoint ordering | Workspace store | Native store is authoritative |
| Display sessions and controller attachment | `SessionCoordinator` | Session role, not workspace ownership |
| Input lease arbitration | Display session | `lease_epoch`; survives workspace-host reachability |
| Capability grants | Provider user or workspace owner key | Coordinator/requester cannot mint root grants |
| Capability leases | Authorized issuer | Time-bounded, scoped, revocable |
| Runtime execution | Runtime provider | Does not own workspace state |
| Presentation | Display endpoint | View/present only |
| Device trust | Pairing and device registry | Does not imply membership or capability access |
| Optional coordinator | Discovery/rendezvous/signaling/relay | Must not own workspace state or grants |

**Key invariant:** Pairing, controller attachment, display presentation, capability access, workspace ownership, and collaboration are separate decisions.

### 4.5 Target logical architecture

```mermaid
flowchart TB
  User["User"]

  subgraph Core["AirDesk Core"]
    Workspace["Workspace model and store"]
    Orchestrator["WorkspaceOrchestrator"]
    Session["SessionCoordinator"]
    Capability["Capability resolver and policy"]
    RuntimeRegistry["Runtime provider registry"]
    DeviceRegistry["Device and trust registry"]
  end

  subgraph Protocol["AirDesk Fabric Protocol"]
    ADFP["ADFP semantic protocol"]
    Transport["Transport abstraction"]
  end

  subgraph Devices["Participating devices"]
    Phone["iPhone/iPad native agent"]
    Mac["Mac native agent"]
    Android["Android agent"]
    Browser["Browser / TV endpoint"]
  end

  subgraph Runtimes["Execution providers"]
    Native["Native provider"]
    Wanix["Wanix provider"]
    Web["Browser provider"]
    Remote["Remote provider"]
  end

  User --> Workspace
  Workspace --> Orchestrator
  Orchestrator --> Session
  Orchestrator --> Capability
  Orchestrator --> RuntimeRegistry
  Orchestrator --> DeviceRegistry
  Orchestrator <--> ADFP
  Session <--> ADFP
  ADFP <--> Transport
  Transport <--> Phone
  Transport <--> Mac
  Transport <--> Android
  Transport <--> Browser
  RuntimeRegistry --> Native
  RuntimeRegistry --> Wanix
  RuntimeRegistry --> Web
  RuntimeRegistry --> Remote
```

### 4.6 Three planes

| Plane | Responsibility | Examples |
| --- | --- | --- |
| **Control** | Identity, discovery, policy, workspace coordination, lifecycle | Pairing, trust registry, placement, leases |
| **Data** | Input, files, media, terminal and application data | QUIC/Iroh, WebSocket, WebRTC, local IPC |
| **Presentation** | Visual composition and interaction | Shell, windows, cursor, display endpoint |

The control plane must not become a bulk-data path. The workspace store is not part of the presentation plane. Wanix is not the control plane.

### 4.7 Workspace and application model

```text
WorkspaceManifest
  id, schemaVersion, revision, owner
  metadata
  applications[]
  instances[]
  layout
  preferences
  executionBindings[]
  resources[]
  mergeMetadata[]
  recovery
```

- The manifest is desired state.
- It must not contain credentials, private keys, raw terminal output, clipboard contents, or arbitrary remote URIs.
- Observed application/runtime state is separate and is never merged into the manifest.
- Structural updates are single-writer and carry an expected `workspace_seq`; stale writes are rejected.
- Display geometry may render optimistically on a controller, but canonical geometry follows host receive order in v1.
- Each synchronizable field carries `lww`, `append-log`, or `manual` merge metadata even before sync is enabled.
- Identity, ownership, security, placement, and structural state default to `manual`.

Applications are provider-neutral workspace entities:

```text
AirDeskApplicationManifest
  schemaVersion
  id, version, name
  entrypoint
  runtimeTargets[]
  requiredCapabilities[]
  presentation
  permissions[]
  quotas
  lifecycle
```

WASI applications pin a Component Model world and version. `wasip1`, WASI 0.2, WASI 0.3, and WASIX are distinct targets, not aliases. Failed or unavailable instances remain in the workspace with their definitions.

### 4.8 Runtime architecture

Runtime providers implement a lifecycle contract:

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

| Provider | Role |
| --- | --- |
| **Native** | Native apps, platform APIs, hardware acceleration, background work |
| **Wanix** | Portable WASI workloads, virtual filesystem, shell, terminal, namespaced tasks |
| **Browser** | Web apps, browser tools, browser-side presentation |
| **Remote** | Remote Wanix over 9P, SSH-backed apps, RDP RAIL/Xpra adapters, later |

Wanix is the preferred portable runtime where its sandbox and namespace model fit. It is not required on every device and is not the orchestration or workspace authority.

Target standards posture:

- **WASI 0.2 Component Model worlds:** baseline target.
- **WASI 0.3:** evaluation target after Wanix/toolchain qualification.
- **WASIX:** vendor extension only.
- **WebTransport:** optional qualified browser transport, not a requirement.
- **9P:** preferred remote namespace import/export where it fits.
- **WebAuthn/FIDO2:** future user identity, separate from device keys.

### 4.9 Device and capability model

A device may be a workspace host, controller, display endpoint, capability provider, execution provider, or several roles at once. Roles are negotiated per session/workspace and never imply ownership.

Capabilities are scoped descriptors such as:

- `airdesk://media/camera/capture`
- `airdesk://fs/documents/read`
- `airdesk://input/pointer`
- `airdesk://display/output`
- `airdesk://compute/wasi/execute`

Authorization considers device identity, workspace, application instance, scope, user consent, lease validity, platform permission, and revocation state.

Grant properties:

- `COSE_Sign1` tokens signed with Ed25519.
- Root grants issued only by the provider's authenticated user or workspace owner key.
- Delegation depth at most three hops.
- Each hop may attenuate scope, operations, and expiry.
- Effective validity is the latest `nbf` to the earliest `exp`.
- `cnf` requires proof of possession on every invocation.
- Revocation is signed and sequence-numbered.
- A provider that cannot obtain sufficiently current revocation data fails closed for high-impact capabilities.

Native agents expose platform integration through a capability host ABI. The WIT contract is `airdesk:host-abi@0.2.0`, layered on WASI I/O and mounted through the Wanix host boundary. A runtime never receives unrestricted filesystem, process, or device access.

### 4.10 Presentation architecture

A display endpoint renders a workspace but is not its authority.

Current presentation paths:

- home desktop surface in the iOS app;
- full-screen phone/tablet preview;
- external display and AirPlay;
- browser presentation endpoint;
- Google Cast development receiver.

The iOS desktop is a bundled Wanix desktop in a `WKWebView`, not a stream of a remote Mac desktop. A `DesktopSurface` owns the `WKWebView` and can reattach the same web view to home, preview, or external display containers. The browser endpoint streams view-only JPEG surface frames and does not accept input or workspace writes.

### 4.11 Protocol architecture: ADFP

ADFP (AirDesk Fabric Protocol) is the semantic protocol between components. It is transport-neutral, versioned, and does not transfer workspace authority.

`protocol/airdesk.fbs` is the canonical FlatBuffers schema. Generated Swift, TypeScript, Rust, and Kotlin bindings are authoritative for field IDs.

The root `Envelope` carries:

- `version`;
- baseline `MessagePayload` (`InputEvent`, `ControlMessage`);
- optional `ControlHeader` (message identity, device role, correlation, expiry, cancellation);
- additive `FabricPayload` for identity, pairing, capabilities, display sessions, sync records, and group membership.

Key modules:

| Module | Purpose | Status |
| --- | --- | --- |
| **AD-WS** | Workspace desired/observed state, placement | Active |
| **AD-DEV** | Device identity, discovery, pairing, health | Early/in progress |
| **AD-CAP** | Capability advertisement, leases, revocation, remote-app descriptors | Early/in progress |
| **AD-RUNTIME** | Runtime provider lifecycle and execution status | Active MVP |
| **AD-RESOURCE** | Scoped file/resource RPC | Active MVP |
| **AD-INPUT** | Pointer, keyboard, touch, controller events | Active MVP |
| **AD-DISPLAY** | Display capability, viewport, presentation status | Active MVP |
| **AD-APP / AD-WINDOW** | Application and window presentation | Early |
| **AD-SYNC** | Encrypted workspace synchronization | Early |
| **AD-MEDIA / AD-AI / AD-GROUP** | Future media, intent, and collaboration | Later/foundations |

Protocol versioning is independent per surface: ADFP envelope, module, workspace schema, runtime provider, host ABI, capability descriptor, application manifest, WASI target, and transport binding. Unknown required fields and unknown major versions fail closed. FlatBuffers fields are append-only and CI checks conformance against a frozen baseline.

### 4.12 Transport architecture

| Transport | Role |
| --- | --- |
| **Local IPC / loopback HTTP+WS** | Same-device components; browser bootstrap with origin checks |
| **Iroh/QUIC** | Native peer data plane; direct-first, explicit relay policy |
| **WebSocket + TLS** | Browser endpoint baseline and control fallback |
| **WebRTC data channels** | Direct device data path where applicable |
| **WebTransport** | Optional browser data candidate; not required |
| **AirPlay / external display** | Presentation fallback |
| **Cast custom messaging** | Development presentation only |
| **Encrypted relay** | Explicit fallback, never a hidden prerequisite |

Channel classes separate low-latency movement from reliable input and bulk streams:

- **Channel 0:** control and handshake.
- **Channel 1:** 16-byte packed pointer movement, unreliable or ordered as available; stale frames dropped.
- **Channel 1R:** reliable ordered input edges, keyboard, text, scroll, focus.
- **Channels 2..N:** runtime and PTY streams with byte-credit flow control.
- **Channels M..K:** scoped resource/VFS streams.

Movement frames carry no session/controller identity; the receiver derives it from the authenticated connection. Raw movement frames are never accepted on shared or unauthenticated paths.

### 4.13 Identity, pairing, and trust

Identity surfaces are separate:

- **Workspace identity:** stable logical workspace.
- **User identity:** local personal identity initially; WebAuthn/FIDO2 later.
- **Device identity:** long-lived Ed25519 key with P-256 fallback.
- **Session identity:** one controller/display session.
- **Runtime identity:** one provider instance.

Pairing establishes device trust only.

Current native pairing flow:

1. Host displays a QR code or PIN.
2. Controller scans/enters it.
3. Peers connect over a direct Iroh pairing channel.
4. AD-PAIR-1 runs RFC 9383 SPAKE2+ over P-256 with channel binding.
5. Both users confirm a six-digit SAS.
6. The device is promoted from pending to trusted.
7. Workspace sync keys are derived from the pairing transport key after SAS.

The PIN is short-lived and rate-limited. Discovery is not trust. A discovered device remains untrusted until pairing succeeds. Pairing does not grant workspace ownership, membership, collaboration, display authority, or optional capability access.

### 4.14 Persistence, recovery, and sync

Persistence domains are independent:

| Domain | Persistent content | Recovery boundary |
| --- | --- | --- |
| **Workspace** | Identity, manifest, layout, preferences, app definitions | Does not restore runtime processes |
| **Device** | Keys, pairing records, capability state, cache | Does not restore workspace ownership |
| **Runtime** | Provider instance, volumes, terminal sessions | Does not restore workspace identity |
| **Session** | Viewport, focus, controller attachment | Does not restore canonical workspace |
| **Resource** | Files, documents, databases, media | External lifecycle |

Recovery rules:

- Display reconnect must not recreate the workspace.
- Runtime crash must not erase application definitions.
- Device disconnect must not revoke workspace ownership.
- Corrupt records must not be silently replaced with empty defaults.
- Recovery must report exactly what was restored, restarted, reconnected, suspended, left unavailable, or lost.

The native workspace store is authoritative. Browser storage may cache presentation state but is not the canonical workspace store. Cross-device sync is later, encrypted, and operation-based. Workspace-wide CRDTs are explicitly rejected; CRDTs are reserved for shared documents in Release 5.

### 4.15 Security and privacy model

- Device private keys stay in platform secure storage.
- Workspace manifests never contain credentials or private keys.
- Remote SSH pins the server host key and stores passwords in Keychain.
- Loopback is not automatically trusted; origin and token checks still apply.
- Browser endpoints require secure contexts and explicit loopback origin policy.
- Capability access is lease-scoped and fail-closed.
- Cross-origin isolation and `SharedArrayBuffer` are required only for the threaded Wanix profile.
- An optional coordinator may assist discovery, signaling, or relay but cannot own workspace state, hold device private keys, mint grants, or read payload content silently.
- Relay is encrypted and explicit, never a silent substitute for a failed direct path.

Threats explicitly in scope include cross-site WebSocket hijacking, malicious pairing payloads, replay, stolen device keys, forged leases, stale revocation, endpoint impersonation, cross-workspace controller reuse, and relay traffic analysis.

### 4.16 Current implementation architecture

```mermaid
flowchart TB
  subgraph iOS["iOS / iPadOS app"]
    Root["SwiftUI root and session routing"]
    Session["SessionCoordinator"]
    Input["Input dispatcher and pointer model"]
    Preview["Full-screen preview + direct touch"]
    Surface["DesktopSurface"]
    Terminal["WTerm terminal UI"]
    SSH["SwiftNIO SSH PTY"]
    Pairing["Identity and Iroh pairing"]
    LocalStore["Workspace store and recovery"]
    AssetServer["Loopback asset server"]
  end

  subgraph WebContent["WKWebView / WebContent"]
    Shell["Bundled desktop shell"]
    WinBox["WinBox window manager adapter"]
    Wanix["Wanix runtime and VFS"]
    WTermCore["Ghostty WASM terminal core"]
  end

  subgraph NativeFabric["Native fabric"]
    ADFP["ADFP codecs"]
    Iroh["Iroh peer transport"]
    BrowserHost["Browser endpoint host"]
  end

  Root --> Session
  Session --> Input
  Session --> Preview
  Session --> Surface
  Surface --> Shell
  Shell --> WinBox
  Shell --> Wanix
  Terminal --> WTermCore
  Terminal --> SSH
  Root --> Pairing
  Root --> LocalStore
  Input --> Surface
  Preview --> Surface
  Surface --> AssetServer
  Pairing --> Iroh
  Session --> ADFP
  ADFP --> Iroh
  Session --> BrowserHost
```

Repository component map:

| Area | Implementation |
| --- | --- |
| iOS app shell | SwiftUI app, sessions, settings, pairing, runtime routing |
| Desktop surface | `WKWebView`, loopback asset server, bridge, external display |
| Desktop shell | TypeScript from `web/src`, bundled under `AirDesk/Resources/DesktopShell` |
| Input | Normalized events, packed movement, pointer ballistics, direct touch, trackpad |
| Terminal | WTerm + Ghostty WASM, transcript replay, semantic blocks, SSH PTY |
| Workspace | Manifest, store, orchestration, host handoff, recovery |
| Identity/fabric | Ed25519/P-256 identity, AD-PAIR-1, Iroh, ADFP, capabilities |
| Browser endpoint | Loopback host service, scoped presentation frames, policy |
| Android | Kotlin/Compose controller/display baseline, pairing, capabilities |
| Shared core | Rust `core/` workspace, UniFFI, WASM, sync and protocol codecs |
| Persistent PTY | `core/airdeskd`, ADFP terminal frames, bounded replay, local leases |

---

## 5. Status and qualification

### 5.1 Current status snapshot

| Area | State |
| --- | --- |
| iPhone/iPad controller | Working |
| Wanix desktop and WinBox windows | Working |
| WTerm + Ghostty terminal | Working, default |
| Remote SSH PTY | Working, opt-in |
| AirPlay/external display | Implemented; hardware gates pending |
| Google Cast receiver | Development app |
| Browser endpoint | Loopback, view-only, app wiring implemented |
| Device identity and pairing | Native PIN/QR over Iroh, SAS trust, revoke/remove |
| Capability catalog | iOS/Android descriptors; enforcement/distribution incomplete |
| Workspace model and orchestration | Implemented with tests |
| Cross-device sync | Encrypted foundations and shared-core merge in progress |
| Android | Unit-tested baseline; on-device install pending |
| Shared core | FFI/WASM with feature-flagged cutover and fallback |
| App Store release | Not ready |
| Test baseline | Repository snapshot records 585 iOS unit, 323 web, and 174 Android tests passing; the latest preview changes require a fresh full run |

### 5.2 Key limitations and open gates

- ADR-007 (WinBox + WTerm) remains `Proposed`; parity and conformance gates remain.
- Cast parity, external-display safe areas, 1080p/60 FPS, signed offline install, Xcode 26 Cast SDK, and category-D parity are pending.
- Terminal resize updates `COLUMNS`/`LINES` for later commands but does not yet deliver a true PTY resize to a running full-screen program.
- Transcript replay restores text, but the Wanix shell process still restarts; live process resumption over a deployed transport is not claimed.
- Capability revocation distribution, native invocation enforcement, browser signaling, capture streaming, file transfer, and remote invocation are incomplete.
- Cross-device workspace sync exists in foundations but is not a complete qualified product path.
- Browser endpoint is loopback-only and view-only in practice; non-loopback transport and a production presentation page are pending.
- Android has not been installed on a physical device and is not release-qualified.
- App Store distribution, background execution, JIT, casting, and external-display constraints still require product and platform qualification.

### 5.3 Decision status vs implementation status

Most fabric architecture is captured in `Proposed` ADRs. Code may exist behind flags, and didactic documents may describe the target state, but **code presence does not promote a decision**. External reviewers should treat the architecture as:

- **Accepted baseline:** multi-runtime direction, Iroh native transport, native pairing crypto profile, terminal engine, shared-core boundary direction, operation-log sync direction.
- **Proposed/in progress:** workspace authority, orchestration, capability enforcement, browser endpoint topology, multi-controller ownership, most of the device fabric.
- **Research:** universal compute fabric, remote application protocols, WASI 0.3 adoption, distributed scheduling.

---

## 6. Roadmap and gates

The release sequence is currently paused pending the universal compute fabric R6 decision. The intended sequence remains:

### Release 1: Stable personal workspace

**Goal:** A coherent, recoverable workspace on one device.

Gates:

- workspace survives shell close and runtime/application failure;
- corrupt or future schemas are rejected safely;
- Wanix failure is reported, not hidden by another runtime;
- providers execute only qualified `(provider, world)` pairs;
- no credentials or private keys in the manifest.

### Release 2: Personal device fabric

**Goal:** A second device contributes an authorized capability.

Gates:

- pairing does not grant workspace ownership;
- unauthorized capability requests fail closed;
- device disconnect preserves workspace and desired state;
- multi-controller input never creates ambiguous keyboard focus.

### Release 3: Universal display endpoints

**Goal:** Present the workspace beyond the host device.

Gates:

- browser endpoint cannot become workspace authority;
- CSP/SRI and hosted-endpoint threat model pass or stay local-only;
- browser starts single-threaded without `SharedArrayBuffer`;
- WebTransport falls back to WebSocket when unavailable;
- reconnect does not recreate the workspace;
- Cast remains development-only until hardware qualification.

### Release 4: Distributed execution

**Goal:** Run workloads on the most appropriate device.

Gates:

- placement is explicit and explainable;
- 9P namespace import cannot bypass capability leases;
- remote execution respects leases and quotas;
- network loss produces typed failure and recoverable observed state;
- remote application persistence is reported truthfully;
- sync avoids silent multi-writer corruption and workspace-wide CRDTs.

### Release 5: Intent and collaboration

**Goal:** Operate and share workspaces at a higher level.

Gates:

- destructive agent operations require explicit approval;
- user identity and device trust remain separately testable;
- membership and revocation are testable;
- shared state has an explicit conflict model;
- collaboration is not inferred from pairing or controller attachment.

---

## 7. Risks and questions for external review

### Product and strategy

1. Is the single-device workspace compelling enough to earn adoption before the fabric exists?
2. Is “workspace, not remote desktop” understandable to users, or does the product need a narrower initial story?
3. Which fabric features are essential to the first paid release, and which should remain research?
4. Is the Pro Wanix Kernel entitlement a viable business boundary without fragmenting the core experience?
5. Does the product depend too heavily on a custom desktop shell rather than native apps or conventional remote application protocols?

### Architecture

6. Is the split between workspace host, orchestrator, session coordinator, and device agents operationally practical, or too abstract for the first releases?
7. Is a single-writer workspace host with explicit handoff sufficient, or will controller/display expectations force premature convergence?
8. Are the proposed capability, lease, and grant semantics implementable across iOS, Android, browser, and future hosts without excessive complexity?
9. Is the operation-log sync model the right compromise between LWW, append logs, and CRDTs?
10. Is the Wanix namespace/9P boundary a credible portability layer, or does it create a second platform to maintain?
11. Does the architecture preserve local-first behavior when the coordinator or relay is unavailable?
12. Is there a clear migration path from the current `WKWebView`-centric implementation to provider-neutral application presentation?

### Security and trust

13. Is AD-PAIR-1/SPAKE2+ channel binding sufficient for native-native and future browser pairing?
14. Can capability revocation be distributed quickly enough for high-impact capabilities?
15. What is the minimum native enforcement required before remote invocation is safe to enable?
16. How should browser endpoint identity, certificate binding, and hosted-page integrity be qualified?
17. Is the current separation between device trust, workspace ownership, and collaboration strong enough to survive future sharing features?

### Performance and platform

18. Can the bundled Wanix desktop reach the target 60 FPS at 1080p on supported devices and external displays?
19. What are the App Store constraints on JIT, WASM, background execution, casting, external displays, and persistent connections?
20. Is `WKWebView` WebContent CPU/memory behavior acceptable under long-running desktop, terminal, and animation workloads?
21. Does Android WebView behave equivalently enough for a shared shell and protocol layer?
22. Is browser presentation over JPEG frames sufficient for the first endpoint, or does it need a real remote-surface protocol earlier?

### Delivery

23. What is the smallest demonstrable “workspace survives device/display change” scenario that should be used as the first external milestone?
24. Which qualification gates are true release blockers versus documentation debt?
25. Should the fabric research pause be time-boxed with explicit adopt/hybrid/stop criteria and a dated decision?

---

## 8. Glossary

| Term | Meaning |
| --- | --- |
| **Workspace** | Persistent logical environment independent of device, runtime, and display |
| **Workspace host** | Single writer for manifest commits, structural sequencing, and orchestration |
| **Workspace store** | Durable native persistence and recovery journal |
| **Orchestrator** | Resolves devices/capabilities/runtimes, places work, reconciles state |
| **Session coordinator** | Owns display sessions, controller attachment, and input leases |
| **ADFP** | AirDesk Fabric Protocol; transport-neutral semantic protocol |
| **AD-PAIR-1** | AirDesk pairing protocol using SPAKE2+, channel binding, SAS, and key schedule |
| **ADFP module** | Versioned semantic area such as AD-INPUT or AD-RUNTIME |
| **Capability** | Scoped device or runtime function exposed through explicit authorization |
| **Lease** | Time-bounded, scoped, revocable authorization to use a capability |
| **Grant** | Signed token authorizing a capability scope, with bounded delegation |
| **Wanix** | Plan 9-inspired portable namespace, task, shell, and WASI runtime |
| **WASI 0.2 world** | Baseline portable application execution target |
| **WinBox** | Window manager used behind an AirDesk-owned adapter |
| **WTerm / Ghostty** | Terminal renderer and WASM terminal core |
| **Iroh** | Native peer transport/QUIC data plane |
| **AD-RESOURCE** | Scoped resource/VFS RPC module |
| **AD-RUNTIME** | Runtime lifecycle and PTY stream module |
| **Truthful recovery** | Reporting exactly what was restored, restarted, reconnected, or lost |

---

## Appendix: source documents

This file is a standalone synthesis. Deeper internal references:

- Product: `docs/product/product-vision.md`, `product-principles.md`, `product-roadmap.md`
- Architecture: `docs/architecture/system-overview.md`, `workspace-domain-model.md`, `workspace-orchestration.md`, `runtime-architecture.md`, `device-fabric.md`, `device-agent-architecture.md`, `capability-model.md`, `presentation` and persistence documents
- Protocol: `docs/protocols/adfp-overview.md`, `transport-mapping.md`, `protocol-versioning.md`, `ad-pair-1.md`, `browser-endpoint.md`
- Decisions: `docs/adr/README.md` and individual ADRs
- Planning: `docs/planning/release-roadmap.md`, `universal-compute-fabric-research.md`
- Implementation status: root `README.md`
