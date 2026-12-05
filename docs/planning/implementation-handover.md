# Implementation handover

- **Status:** Paused at the user's request; handover only. No builds or tests were run in this continuation.
- **Branch:** `dev`, reported ahead of `origin/dev` by two commits.
- **Working tree:** Resumed implementation remains uncommitted. This handover document is also a new, uncommitted file.

## Product direction and guardrails

- Build toward a goal-oriented, local-first workspace spanning macOS, iOS and Android.
- macOS is the first durable workspace host and owns structural workspace writes. iOS and Android are controllers/displays and consent-based capability providers, not workspace authorities.
- Product delivery and research proceed in parallel with feature-specific evidence gates. Security, privacy, authorization/revocation, integrity/recovery and licensing remain hard gates.
- Do not imply that iOS can keep an always-on daemon alive while suspended. iOS reconnect is foreground-triggered. Android background execution must remain user-visible and policy-compliant.
- Existing network research did not qualify a direct-underlay Iroh path: the tailnet result used a DERP-relayed underlay. Physical-device background behavior is also unqualified.

## Work already present before this paused implementation

Earlier work in the repository established the cross-platform plan and updated product, roadmap and research documents. It also added the first native macOS workspace MVP and CI lane:

- `AirDeskMac/` app target creates/reopens a durable local workspace manifest.
- `AirDeskMacTests/` covers the local workspace host.
- `project.yml` and `.github/workflows/macos.yml` include the target.
- This MVP does **not** host fabric networking, pairing or sync.

The latest two local commits shown by `git log` are `24bfee8` (native macOS app target) and `dd53272` (cross-platform plan and documentation). No commits, pushes or pull requests were made for the resumed work.

## Uncommitted implementation

### iOS trusted-peer reconnect

- `AirDesk/Identity/TrustedPeerReconnectStore.swift` stores a paired peer's ticket in Keychain, keyed by device ID and bound to the expected endpoint ID; validates inputs and rejects endpoint mismatches.
- `AirDesk/Identity/PairingLiveSession.swift` captures the other endpoint's ticket during pairing and checks the expected endpoint identity when connecting.
- `AirDesk/Fabric/IrohFabricPeer.swift` adds expected-identity validation, connected-peer lookup and per-peer disconnect; `IrohFabricChannel.swift` defines the mismatch error.
- `AirDesk/App/AppEnvironment.swift` saves credentials only for trusted peers, attempts reconnect when fabric is enabled and the app becomes active, limits connection activation to trusted endpoints, and deletes credentials/disconnects on removal or revocation.
- `AirDesk/App/SceneDelegate.swift` forwards activation; `AirDesk/Features/Settings/PairingSettingsView.swift` saves the controller's credential after SAS verification and routes device removal through the environment; `FabricSettingsView.swift` adds the endpoint toggle and accurately describes the iOS foreground limitation.
- Added `AirDeskTests/TrustedPeerReconnectStoreTests.swift`; updated pairing and Iroh peer tests.

Reconnect currently happens on relevant app/settings lifecycle events, not through a background daemon or a continuous retry loop. A stale/failed ticket is retried on a later foreground activation. The Mac peer is not wired into this iOS reconnect path.

### macOS login item

- `AirDeskMac/MacWorkspaceModel.swift` and `MacWorkspaceHomeView.swift` add an opt-in `SMAppService.mainApp` login item. It reopens the **local** workspace only; it does not make macOS a network/fabric host. Compilation and approval behavior still need validation.

### Android endpoint availability

- `AndroidFabricService.kt` starts the direct-only Iroh endpoint in a user-started foreground service and reports status in a persistent notification.
- `AppViewModel.kt` persists an opt-in setting; `SettingsScreen.kt` exposes it and requests Android 13+ notification permission; `AndroidManifest.xml` declares the service, `remoteMessaging` type and permissions.
- `IrohFabric.kt` recreates its scope and incoming channel after shutdown so the endpoint can restart.

This service keeps only the endpoint alive. It does not yet attach workspace sync or implement trusted-peer reconnect. Notification, foreground-service and process/service lifecycle behavior has not been qualified on a physical device.

## Validation still required

1. Review the full working-tree diff, including untracked files. `git diff` does not include untracked files by itself.
2. Build/test iOS and run the new trusted-peer, pairing and Iroh tests. The repository's iOS CI uses `scripts/ci-ios.sh`; UI coverage is separate.
3. Build/test the macOS scheme, especially `SMAppService` compilation, login-item registration/unregistration and the user approval path. `.github/workflows/macos.yml` runs `xcodebuild test -scheme AirDeskMac` on macOS 15/Xcode 16.4.
4. Run Android CI-equivalent checks: from `android`, `./gradlew --no-daemon testDebugUnitTest lintDebug assembleDebug --console=plain`. Then qualify opt-in start/stop, notification denial, service restart/process death and Android-version policy behavior on physical hardware.
5. Test pairing, trusted reconnect, endpoint identity mismatch, revocation and failure recovery end-to-end. Record physical-device results separately from simulator/emulator results; do not infer background survival from a build or unit test.
6. Update research evidence and product/support claims only after those checks. The direct-underlay Iroh and physical-device background evidence gates remain open.

No builds or tests are known to have failed; none were run for this work. GitHub Actions workflows exist, but the current uncommitted changes have not been submitted to them.

## Documentation drift to revisit

`docs/planning/cross-platform-workspace-plan.md` still says there is no Mac app target in its “Current platform shape” section. That statement predates the native Mac MVP and should be reconciled when implementation status is next documented. Avoid recording unverified runtime hosting or fabric behavior as completed.
