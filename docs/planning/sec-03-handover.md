# SEC-03 Handover

## Current instruction

The user has now asked to commit pending work and build/test it. The two previously identified Swift compile blockers have local fixes but remain unverified. Do not push these changes without fresh explicit authorization; only the three earlier SEC-03 commits were authorized for push. The current GitHub status is for pushed commit `6d64303`, not this working tree.

## Goal and decisions

The original request was to complete SEC-03 blockers and follow-on work. The user later authorized pushing three existing commits, then requested implementation of authenticated grant exchange, a separate terminal route, dynamic trust/revocation updates, and sandbox/backend qualification. They subsequently stopped work, asked for handover notes, and asked to continue from those notes. The latest instruction is to stop and hand over.

Decisions to preserve:

- Keep `airdeskd-fabric` as the network-facing terminal endpoint. The Mac app sends its authenticated endpoint ID/ticket to iOS, which establishes a separate terminal connection.
- Retain Mac App Store distribution and sandboxed app/helpers. Do not switch to Developer ID or assume PTY access works in the sandbox.
- Bind grant requests to authenticated endpoint-to-device registry mappings. Never treat a terminal-frame `client_id` as caller identity.
- Keep Ed25519 COSE grants for this tranche. The Mac app signs with its existing device identity; private-key bytes must not be sent to the daemon.
- Keep `.airdeskd` fail-closed until authenticated host-grant exchange works. Do not claim SEC-03 completion or post-quantum protection.
- Wanix is only a candidate, not a qualified drop-in PTY. Its stream is in-memory and single-consumer; resize, independent shell lifetime, and survival across WebView restarts remain unqualified.
- The user authorized pushing only commits `9978a94`, `88e56e0`, and `6d64303`. Do not push further SEC-03 changes without fresh, explicit authorization.

## Repository and pushed commits

- Repository: `amharik/AirDesk`
- Branch: `dev`
- Remote: `origin`
- No pull request exists, based on the last known state.
- These commits were pushed to `origin/dev` with the user's authorization:
  - `9978a94` — `SEC-03: add terminal grant verification`
  - `88e56e0` — `SEC-03: add Mac terminal grant signer`
  - `6d64303` — `SEC-03: prototype Wanix terminal stream`
- No commits or pushes were made for the subsequent uncommitted work.

## Uncommitted work reported in the last summary

Earlier retained edits:

- `.github/workflows/ios.yml` and `.github/workflows/macos.yml`: invoke scripts with `bash`.
- `core/airdeskd/tests/daemon.rs` and `core/airdeskd/tests/fabric_bridge.rs`: Rust formatting edits.
- `docs/planning/architecture-remediation-handover.md`: handover content that is now stale relative to the partial work below.

Additional edits made after the user asked to continue from the prior notes:

- `.github/workflows/android.yml` and `.github/workflows/core.yml`: invoke Android and WASM build scripts with `bash` (WASM invocation retains `AIRDESK_CORE_WASM_VERIFY_DETERMINISM=1`).
- `core/airdeskd/src/fabric.rs`: added shared, replaceable `TrustedPeerRegistry`; bridge inbound/outbound frame checks use current endpoint-to-device mappings; active connections poll for revocation and close with `peer trust revoked`.
- `core/airdeskd/src/lib.rs`: exports `TrustedPeerRegistry`.
- `core/airdeskd/tests/fabric_bridge.rs`: tests replacing the registry with an empty map and asserts active connection closure.
- `AirDesk/Fabric/IrohFabricChannel.swift`: added reliable `.terminalGrant = 8` channel.
- `AirDesk/Remote/TerminalGrantExchange.swift`: added Codable request/response/refusal protocol, terminal route descriptor for ALPN `airdesk/terminal-fabric/0`, validation and size bounds.
- `project.yml`: includes the new exchange file in the Mac target.
- `AirDesk/Fabric/IrohFabricPeer.swift`: authenticated-peer grant request/response handling, correlation IDs, timeout and disconnect failures.
- `AirDesk/Input/SessionInputTransport.swift`: extended `IrohFabricInputRouting` with async grant requests.
- `AirDeskMac/MacPairingFabricPeer.swift`: sends/receives grant messages on the dedicated channel.
- `AirDeskMac/MacPairingModel.swift`: handles grant requests using trusted endpoint registry mapping, checks requested scope/workspace/runtime, signs a grant, and returns configured route. Its default route provider is `nil`.
- `AirDeskMac/AirDeskMacApp.swift`: provides Mac workspace ID to `MacPairingModel`.
- `AirDesk/Remote/IrohTerminalFabricTransport.swift`: configures a route and connects on a separate terminal ALPN, verifies expected endpoint ID, exchanges `.terminal` frames; in-memory outbound mode remains for tests.
- `AirDesk/Remote/AirdeskdTerminalTransport.swift`: added `AirdeskdTransportError.alreadyConnected`.
- `AirDesk/Remote/TerminalReplayHandoff.swift` and `AirDesk/Remote/PersistentTerminalController.swift`: provider grant-token refresh support on a persistent terminal session.
- `AirDesk/Remote/FabricTerminalDriver.swift`: stores route/expiry, refreshes before expiry and before writes/resizes, updates the persistent session's lease token, and fails closed on refresh errors.
- `AirDesk/Session/SessionCoordinator.swift`: starts `.airdeskd` terminal requests through authenticated fabric, configures separate route, uses signed token for terminal frames, and configures grant refresh.
- `AirDeskTests/FabricTerminalDriverTests.swift`: test for refreshing an expiring provider grant before a write.
- `AirDeskTests/TerminalGrantExchangeTests.swift`: message round-trip, invalid response/route, and size-bound tests.

All these changes are uncommitted according to the last summary. The final git status was not checked; do not assume the exact working-tree contents or that there are no other changes. Preserve existing work if resuming.

## Known implementation blockers

1. The missing `TerminalGrantRequest.desktopApplicationId` constant and `StubLeaseFabric.requestTerminalGrant` conformance have fixes in the current working tree, but neither has been validated by a build or test.
2. The production Mac app composition does not configure a terminal route provider in `MacPairingModel`; its default is `nil`. Real grant requests are therefore refused with `TerminalGrantExchangeError.routeUnavailable`. No existing app component starts `airdeskd-fabric` or supplies its endpoint ticket.
3. `TrustedPeerRegistry` can be replaced at runtime, but `airdeskd-fabric` currently constructs it from static CLI peer arguments. It is not connected to the Mac pairing registry or another dynamic registry source. Daemon issuer-key configuration also remains static.
4. Sandbox qualification is open. `airdeskd` and `airdeskd-fabric` are not packaged or run by the Mac app. App Sandbox is enabled, and no sandbox-signed PTY/backend test establishes the route's viability.
5. The suspected `makeRequest` retain cycle was addressed by capturing the active workspace ID instead of `self`, but this has not been validated. The Swift change set remains uncompiled and may contain further build or logic issues.
6. End-to-end tests are still needed for authenticated peer mismatch, host refusal, expiry/refresh, replay, revocation, and denial before terminal start. Do not claim the route works end-to-end while its production provider is unset.

## CI known state

For pushed commit `6d64303`, the latest reported status was 8 failures and 2 passes. `rust` and `bindings` passed. This status does not include the current working tree.

- Daemon job `148748954570` failed Rust formatting checks in `core/airdeskd/tests/daemon.rs` and `core/airdeskd/tests/fabric_bridge.rs`; formatting edits have since been made but not verified.
- Android job `148748956454` and WASM job `148748954569` failed because build scripts were invoked directly without execute permission. Their workflows now use `bash`; not rerun.
- macOS job `148748955482`, iOS test job `148748955148`, and UI jobs `148748955737` / `148748955740` failed for the same direct-script permission issue. Their workflows now use `bash`; not rerun.
- Desktop-shell check job `148748954099` failed during Vitest startup: the optional `@rolldown/binding-wasm32-wasi` native binding was missing on the macOS runner. This remains unresolved.
- No build, Rust formatting, or tests have run for the current working tree. GitHub Actions is the available build/test path; a push is required to test this commit, and no push is authorized yet.

## If the user resumes implementation

First inspect current state without overwriting anything:

1. Run `git_status` and inspect the full relevant `git_diff`; preserve the uncommitted work and identify any user changes since this handover.
2. Fix the two known Swift compile blockers (`TerminalGrantRequest.desktopApplicationId` and `StubLeaseFabric.requestTerminalGrant`), then inspect the full Swift diff for further integration and lifecycle issues, including the possible retain cycle.
3. Add authenticated grant-exchange coverage for mismatched authenticated peers, refusal, expiry/refresh, replay, revocation, and denial before terminal start.
4. Wire a real terminal route descriptor to the `airdeskd-fabric` endpoint/ticket in production composition. Keep fail-closed behavior until that route is present and verified.
5. Connect `TrustedPeerRegistry` to a safe dynamic pairing-registry source; test active-operation denial and connection closure after revocation. Do not leave production behavior dependent on static CLI maps.
6. Qualify the terminal backend and PTY behavior under the retained Mac App Store sandbox before packaging helpers or claiming terminal availability.
7. Run Rust format/tests and relevant Mac/iOS checks through available CI. Read the previously unexamined UI/test/WASM failure logs when useful; do not poll queued checks in a loop.
8. Do not commit or push unless the user explicitly asks. Any further push needs fresh explicit authorization.
