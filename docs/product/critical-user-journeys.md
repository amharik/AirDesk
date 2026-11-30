# Critical user journeys — UX analysis

- **Status:** Active analysis — improvements land behind tests; nothing here claims hardware qualification
- **Date:** 2026-11-30
- **Scope:** Map the product's critical user journeys (CUJs), identify friction from code evidence, and sequence usability improvements that do not sacrifice performance
- **Related:** `docs/product/product-principles.md`, `docs/product/product-vision.md`, `docs/planning/100x-masterplan-execution.md` (Phase 4 UX lane), `milestones.md`

## 1. CUJ inventory and current state

| ID | Journey | Path in code | Current state | Top friction |
| --- | --- | --- | --- | --- |
| CUJ-1 | First run to a working desktop | Launch → onboarding route recommendation (`AirDesk/Features/Onboarding`) → runtime connect → boot screen (`index.html#boot`) → auto-opened Finder/Terminal/Welcome (`desktop.js:openInitialWindows`) | Working; one-tap path complete (P4-06) | Gesture tutorial lives inside a Notes window; nothing surfaces it again after dismissal |
| CUJ-2 | Control the desktop from touch | Pointer ballistics + one-euro filter (`AirDesk/Input`, `protocol/fixtures/input/one-euro-v1.json`), keyboard deck, long-press drag | Working; filter on by default (P4-01/02) | Rotate/resize does not resize the floating terminal window; no true PTY `SIGWINCH` (known upstream limitation) |
| CUJ-3 | Real terminal work | WTerm + `@wterm/ghostty`, OSC 133 semantic blocks, remote SSH opt-in (P4-07/08/09) | Working, default | Live process resumption is built (`core/airdeskd`, `PersistentTerminalSession`) but **not wired into terminal controllers**; app kill still restarts the shell |
| CUJ-4 | Present the workspace | AirPlay/external display scenes, phone preview, Cast development receiver, continuity pill (P4-04) | Implemented; hardware gates pending (P5-07/09) | Cast and external-display parity unverified on hardware |
| CUJ-5 | Present in a browser | Browser endpoint loopback page (`web/src/endpoint`) | Working, view-only | 1 Hz JPEG stream feels frozen during stalls — **liveliness badge shipped 2026-11-30**; reconnect attempts were invisible and auto-reconnect gave up silently — **attempt/stop reporting shipped 2026-11-30** |
| CUJ-6 | Pair a second device | QR/PIN → SAS → pending-until-SAS trust → sync activation | Working over Iroh `.pairing`; loopback `/pairing` WebSocket signaling relay now ships in `BrowserEndpointHost` (token-gated, display connections excluded) matching the web `webSocketPairingSignalTransport` | Sync activation still requires manual action on both peers after SAS (milestones "Next" list); the web shell must still wire `webSocketPairingSignalTransport` to the host relay and complete an end-to-end browser pairing run |
| CUJ-7 | Recover a session | Truthful restore report (UX-01), workspace host handoff/degraded mode, continuity pill | Working for layout/state | Live process resume and second-device handoff remain model-only (P5-04/P5-05) |

## 2. Improvement principles applied

- **Truthful status beats optimistic status.** A display that might be stale must say so (done: surface liveliness badge); a reconnect loop must report attempts and must say when it stopped (done: attempt counter + "stopped after 8 attempts" guidance).
- **Guidance at the point of failure, not in documentation.** Failure states now name the next action (check host, use Reconnect) instead of only an error code.
- **No performance sacrifice.** The liveliness timer is a single interval re-reading an in-memory snapshot and updating one text node; the reconnect display adds no transport probes; the one-euro filter and transform-only window movement paths are untouched.

## 3. Shipped in this cycle

1. Surface liveliness badge on the browser presentation page: frame count, last-frame age, explicit `Stalled` state after a configurable quiet period, waiting state before the first frame, hidden when disconnected (injectable clock/poll for deterministic tests).
2. Reconnect truthfulness on the same page: `Reconnecting (attempt N of 8)` while retrying and an explicit `Auto-reconnect stopped after 8 attempts` state with recovery guidance; manual Reconnect restarts the automatic loop.
3. CI: `ios.yml` now also runs the `AirDeskUITests` flow suite on iPhone and iPad simulator destinations and triggers on `core/**` and `protocol/**` changes; `android.yml` and `desktop-shell.yml` trigger on `protocol/fixtures/**` (the DeviceAgent and input contracts drive their suites); every workflow gained `workflow_dispatch`.
4. Gesture-tutorial overlay (CUJ-3): `desktop.js` shows an accessible `#gesture-tutorial` dialog with the Air Cursor gesture list on first launch (Help → Show Gestures re-opens it anytime; `?gestures=1` forces it). Shown-once is persisted as `gesture-tutorial=seen`, dismissal as `done`. UI-test probe launches (`window.AIRDESK_UITEST_PROBE`) never auto-show it, keeping the existing `AirDeskUITests` flows deterministic; `GestureTutorialTests` covers the Help path, dismissal, and the probe skip.
5. Title-bar double-click zoom in the window manager: double-clicking a window title bar toggles maximize/restore (macOS convention); double-clicks on traffic-light buttons are ignored. No new timers or layout work on the movement path.

## 4. Sequenced next (updated after this cycle)

Shipped in this cycle:

1. **Persistent terminal wiring (CUJ-3/7, priority 1).** `PersistentTerminalController` (`AirDesk/Remote/PersistentTerminalController.swift`) now drives `PersistentTerminalSession` over any `PersistentTerminalTransport`: resume loads the last acknowledged sequence from a `PersistentTerminalAckStore` (`UserDefaultsTerminalAckStore`) and attaches with `replayFromSequence`, delivered bytes are acknowledged and persisted so a killed app resumes the live shell without lost bytes, and replay gaps are reported instead of acknowledged. Covered by `AirDeskTests/PersistentTerminalControllerTests.swift` (fresh attach, crash-resume, gap hold, write/resize frames, exit). A concrete socket/Iroh transport remains gated on P5-04 deployment.
2. **Gesture tutorial default-on (CUJ-1, priority 3).** Shipped with `GestureTutorialTests` coverage; see section 3.
3. **Host surface pacing (CUJ-5, priority 5, host side).** `BrowserEndpointService` now paces the 1 Hz surface tick from tick start (`Task.sleep(for: max(remaining, .zero))`) so slow JPEG captures no longer drift the cadence; revisions stay contiguous by design, so the web `surfacePacing()` skip counter reports real gaps only.

Still open (no claims):

| Priority | Improvement | CUJ | Where | Gated by |
| --- | --- | --- | --- | --- |
| 1 | Ship the concrete transports into live paths: `FabricFrameChannel` + `AirdeskdTerminalTransport` (Unix socket) and the Iroh-channel variant (`IrohTerminalFabricTransport` over the new `IrohFabricChannel.terminal` reliable channel, wired through `IrohFabricPeer.onTerminalFrame`/`sendTerminal` in `AppEnvironment`) now exist and are unit-tested; the daemon already serves the fabric over its Unix socket. The host-side bridge is now implemented too: the `airdeskd-fabric` binary (ADR-030) pipes the Iroh `airdesk/terminal-fabric/0` ALPN to the daemon Unix socket and is verified by an in-process Iroh-pair test (attach, write, PTY echo). Remaining is a live two-device run and version-alignment check between bridge `iroh` 1.4.1 and controller `IrohLib` | CUJ-3, CUJ-7 | `AirDesk/Remote/IrohTerminalFabricTransport.swift`, `core/airdeskd/src/fabric.rs` | Live two-device verification (hardware) |
| 2 | Automatic transport-key distribution at pairing time — note: sync activation already follows SAS confirmation automatically in `PairingSettingsView.confirm(_:)` (this cycle's audit corrected the earlier "manual Settings step" claim; no code change needed). Browser pairing signaling now has a deployed relay: `BrowserEndpointHost` accepts token-gated `/pairing` WebSocket connections, relays text signals between pairing peers (registered display connections excluded, 64 KiB signal cap), and `BrowserEndpointService.pairingURL` exposes the dialing address; the web shell still needs to connect `webSocketPairingSignalTransport` to it | CUJ-6 | `AirDesk/Web/BrowserEndpointHost.swift`, `web/src/identity/pairing-signaling.ts` | Web shell wiring + end-to-end browser pairing run |
| 3 | Terminal window resize on device rotation into floating windows — the web → `TerminalBridge` `resize` action → `CapabilityScopedTerminal` → PTY path exists, and the bundled desktop shell already relayouts floating windows on viewport change (`desktop.js` resize handlers clamp/resize both WinBox and legacy windows); the remaining work is equivalent relayout inside upstream Wanix/`rc` when windows live there | CUJ-2 | upstream Wanix/`rc` | Upstream Wanix/`rc` change; unkernel ADR-029 trial is the alternative path |
| 4 | Video pipeline (P5-02/03) encoder/decoder for sub-second surface streaming — both halves now ship flag-gated: the web side is an H.264 WebCodecs lane (`SurfaceVideoDecoder`) behind `?video=1` or the `video: true` option, rendering decoded frames to the `endpoint-video` canvas, tracking stale revisions through the shared liveliness/pacing counters, and falling back to the JPEG surface image with an explicit `Video fallback: <reason>` note on any decoder failure (9 `browser-endpoint-video` tests); the host side is a VideoToolbox H.264 encoder (`VideoToolboxSurfaceEncoder`, AVCC description + key/delta samples) pushed as `display.video` frames by `BrowserEndpointService` (shared revision counter, JPEG fallback throttled to every 4th tick while video is active), wired in `AppEnvironment` behind the `browser.video.enabled` UserDefaults flag (4 `BrowserEndpointVideoTests` incl. a VideoToolbox smoke test that self-skips without a codec session). Remaining: a higher video cadence than the current 1 Hz surface tick, a production settings toggle instead of the UserDefaults flag, and live browser verification | CUJ-5 | `web/src/endpoint/video.ts`, `AirDesk/Web/SurfaceVideoEncoder.swift`, `AirDesk/Web/BrowserEndpointService.swift` | Higher cadence + settings surface; live decoder verification in a real browser |

## 5. Verification status

- Web full check: typecheck, lint, 344 tests across 52 files, committed-bundle freshness and license policy pass (11 endpoint-video tests cover the H.264 WebCodecs lane, its JPEG fallback and the `?video=1` gate; 8 endpoint-page tests include the four new liveliness/reconnect cases; 2 window-manager tests cover the title-bar zoom; 2 more cover pacing/skip diagnostics).
- iOS UI flows are exercised by the new `ios.yml` `uitests` job on iPhone and iPad simulators; real-SSH cases self-skip without credentials, as designed.
- No physical-device, Cast, AirPlay or live-network claim is made by this document.
