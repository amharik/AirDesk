# Implementation handover

- **Status:** MAC-02 remains in progress and unverified. MAC-03 now includes trusted-peer reconnect credential persistence, launch-time reconnect and connection controls, but its macOS tests and physical-device qualification remain open.
- **Branch:** `dev`; the current work is local and has not been pushed.
- **Current changes:** MAC-02 and MAC-03 foundations are committed locally; this continuation adds trusted-session transport reconnect without enabling remote input or workspace commands. No CI has run for the latest local work.

## Product direction and guardrails

- macOS is the first durable workspace host and owns structural workspace writes. iOS and Android are controllers/displays and consent-based capability providers, not workspace authorities.
- Pairing is QR-first, with SAS comparison and explicit trust confirmation; legacy PIN remains a manual fallback. Pairing does not grant workspace ownership.
- iOS reconnect is foreground-triggered. Android endpoint background execution must remain user-visible and policy-compliant.
- Iroh defaults to direct-only; self-hosted HTTPS relay is opt-in. Existing DERP-relayed research does not qualify a direct underlay.
- Report manifest recovery, shell restart, transcript replay and live-process survival as distinct outcomes.

## Implemented before this turn

- Native Mac app target and CI lane create/reopen a durable local workspace manifest.
- iOS and Android pairing foundations include QR scanning, SAS-gated trust, cancellation handling and asynchronous crypto/scanning work. Iroh reliable traffic is queued while movement datagrams can bypass bulk traffic, retaining control/input-edge ordering.
- These foundations have not been fully validated on physical devices in this continuation.

## MAC-02 work in progress

- `AirDeskMac/MacWanixRuntime.swift` owns a persistent `WKWebView`, loads the bundled Wanix desktop shell through a loopback asset server, gates state on the shell's native `ready` message, reports failures, and retries a terminated WebKit process with a bounded recovery attempt count.
- `AirDeskMac/MacWorkspaceModel.swift` records the built-in Wanix application, instance, provider/world binding and desired running/stopped state in the journaled workspace manifest. A saved running intent starts a new runtime after app launch and explicitly reports that the prior live process did not survive.
- `AirDeskMac/MacWorkspaceHomeView.swift` adds start/stop controls and an embedded desktop surface. The app stays alive when its last window closes so runtime ownership is not tied to the display view.
- `AirDesk/Web/LocalAssetServer.swift`, the Mac app resources and sandbox network entitlements provide the shell assets on a stable per-install loopback port so WebKit storage keeps a stable origin across relaunches.
- `AirDeskMacTests/MacWorkspaceHostTests.swift` adds manifest desired-state and restart-truth tests. These tests and the XcodeGen/macOS target changes are not yet verified by a build.

## MAC-03 work in progress

- `AirDeskMac/MacPairingFabricPeer.swift` owns the Mac Iroh endpoint using a separate Keychain identity and the existing direct-only fabric framing. It tracks connected endpoint IDs and can retain trusted connections when invitations are stopped.
- `AirDeskMac/MacPairingModel.swift` loads a persistent Mac device identity and peer registry, starts short-lived QR-secret invites, gates trust on SAS confirmation, stores peer reconnect tickets in a Mac-specific Keychain service, reconnects trusted peers on launch or user request, and clears reconnect credentials on revoke/remove.
- `AirDeskMac/MacPairingCenterView.swift` exposes QR invite, SAS confirmation, trusted-peer connection state, reconnect/disconnect controls and peer management. Pairing and reconnect establish device trust/transport only; neither grants workspace ownership or remote-control authority.
- Shared `AdPairLiveSession` lets the Mac endpoint reuse the AD-PAIR-1 exchange without importing the iOS UI or controller/input stack. A Mac loopback pairing-and-reconnect test now covers invitation → SAS → explicit trust → host-model/endpoint recreation → trusted transport reconnect; it has not run yet.

## Remaining priority gates

1. Run the macOS CI target and fix compile/test failures for MAC-02 and MAC-03; smoke-test create → start Wanix → close/reopen window → stop → quit/relaunch, including loopback-port conflict and WebKit process recovery.
2. Route an explicitly authorized controller session to remote input/workspace operations. Trusted transport reconnect and connection visibility are implemented, but no remote input or workspace commands are routed.
3. Qualify iOS↔Mac and Android↔Mac pairing/reconnect/revocation on physical devices. Android foreground-service, process-death and background behavior require device evidence.
4. Complete live multi-device sync qualification, then capability enforcement/revocation integration. Do not claim Android sync parity before its runtime and conflict/recovery path are verified.
5. Keep WebTransport, Cast, remote placement and physical direct-underlay claims behind their hardware/runtime evidence gates.

The existing macOS CI lane is `.github/workflows/macos.yml`; local test commands are `xcodegen generate` and `xcodebuild test -project AirDesk.xcodeproj -scheme AirDeskMac -destination 'platform=macOS' CODE_SIGNING_ALLOWED=NO` on a Mac runner. No CI run was triggered from this working tree.
