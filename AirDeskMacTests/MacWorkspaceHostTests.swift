import AppKit
import XCTest
@testable import AirDeskMac

@MainActor
final class MacWorkspaceHostTests: XCTestCase {
    func testWorkspaceCreationPersistsAcrossHostRecreation() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("AirDeskMacTests-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: directory) }

        let firstLaunch = MacWorkspaceModel(
            storageDirectory: directory,
            deviceId: "mac.test",
            hostName: "Test Mac"
        )
        XCTAssertNil(firstLaunch.bootstrapError)
        XCTAssertNil(firstLaunch.workspace)

        firstLaunch.createWorkspace(named: "Research Workspace")

        XCTAssertNil(firstLaunch.errorMessage)
        XCTAssertEqual(firstLaunch.workspace?.metadata.name, "Research Workspace")
        XCTAssertEqual(firstLaunch.workspace?.metadata.lastActiveDeviceId, "mac.test")

        let nextLaunch = MacWorkspaceModel(
            storageDirectory: directory,
            deviceId: "mac.test",
            hostName: "Test Mac"
        )
        XCTAssertNil(nextLaunch.bootstrapError)
        XCTAssertEqual(nextLaunch.workspace?.id, firstLaunch.workspace?.id)
        XCTAssertEqual(nextLaunch.workspace?.metadata.name, "Research Workspace")
        XCTAssertEqual(nextLaunch.workspace?.recovery.hostEpoch, 1)
    }

    func testCorruptManifestRecoversFromJournalAndSurfacesWarning() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("AirDeskMacTests-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: directory) }

        let firstLaunch = MacWorkspaceModel(
            storageDirectory: directory,
            deviceId: "mac.test",
            hostName: "Test Mac"
        )
        firstLaunch.createWorkspace(named: "Recoverable Workspace")
        XCTAssertNil(firstLaunch.errorMessage)

        let manifestURL = directory.appendingPathComponent(NativeWorkspaceStore.manifestFileName)
        try Data("corrupt manifest".utf8).write(to: manifestURL)

        let recoveredLaunch = MacWorkspaceModel(
            storageDirectory: directory,
            deviceId: "mac.test",
            hostName: "Test Mac"
        )

        XCTAssertNil(recoveredLaunch.bootstrapError)
        XCTAssertEqual(recoveredLaunch.workspace?.metadata.name, "Recoverable Workspace")
        XCTAssertNotNil(recoveredLaunch.recoveryMessage)
    }

    func testWhitespaceOnlyWorkspaceNameIsRejected() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("AirDeskMacTests-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: directory) }

        let model = MacWorkspaceModel(
            storageDirectory: directory,
            deviceId: "mac.test",
            hostName: "Test Mac",
            autoResumeDesiredRuntime: false
        )
        model.createWorkspace(named: "   \n ")

        XCTAssertNil(model.workspace)
        XCTAssertEqual(model.errorMessage, "Enter a workspace name.")
    }

    func testDesktopRuntimeIntentIsPersistedAndStoppedInManifest() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("AirDeskMacTests-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: directory) }

        let model = MacWorkspaceModel(
            storageDirectory: directory,
            deviceId: "mac.test",
            hostName: "Test Mac",
            autoResumeDesiredRuntime: false
        )
        model.createWorkspace(named: "Runtime Workspace")

        let running = try model.persistDesktopIntent(.running)
        XCTAssertEqual(running.applications.map(\.id), [MacWorkspaceModel.desktopApplicationId])
        XCTAssertEqual(running.instances.count, 1)
        XCTAssertEqual(running.instances[0].id, MacWorkspaceModel.desktopInstanceId)
        XCTAssertEqual(running.instances[0].desiredState, .running)
        XCTAssertEqual(running.instances[0].placement?.deviceId, "mac.test")
        XCTAssertEqual(running.instances[0].placement?.providerId, "wanix")
        XCTAssertEqual(running.executionBindings.first?.pinnedWorld, "wasip1")

        let stopped = try model.persistDesktopIntent(.stopped)
        XCTAssertEqual(stopped.instances[0].desiredState, .stopped)
        XCTAssertGreaterThan(stopped.workspaceSeq, running.workspaceSeq)
    }

    func testSavedRunningIntentReportsRestartInsteadOfProcessSurvival() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("AirDeskMacTests-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: directory) }

        let firstLaunch = MacWorkspaceModel(
            storageDirectory: directory,
            deviceId: "mac.test",
            hostName: "Test Mac",
            autoResumeDesiredRuntime: false
        )
        firstLaunch.createWorkspace(named: "Restart Workspace")
        _ = try firstLaunch.persistDesktopIntent(.running)

        let nextLaunch = MacWorkspaceModel(
            storageDirectory: directory,
            deviceId: "mac.test",
            hostName: "Test Mac",
            autoResumeDesiredRuntime: false
        )

        XCTAssertEqual(nextLaunch.desktopRuntimeState, .stopped)
        XCTAssertTrue(nextLaunch.runtimeRecoveryMessage?.contains("previous live process did not survive") == true)
    }

    func testMacIrohPairingCompletesOnlyAfterMatchingSASIsConfirmed() async throws {
        let hostIdentity = try DeviceIdentity()
        let controllerIdentity = try DeviceIdentity()
        let hostRegistry = try DeviceRegistry(storage: InMemoryMacDeviceRegistryStorage())
        let controllerRegistry = try DeviceRegistry(storage: InMemoryMacDeviceRegistryStorage())
        let hostPeer = MacPairingFabricPeer(identitySeed: Data(repeating: 0x31, count: 32))
        let controllerPeer = MacPairingFabricPeer(identitySeed: Data(repeating: 0x32, count: 32))
        let host = AdPairLiveSession(
            role: .host,
            identity: hostIdentity,
            peer: hostPeer,
            registry: hostRegistry,
            peerDisplayLabel: "Mac host"
        )
        let controller = AdPairLiveSession(
            role: .controller,
            identity: controllerIdentity,
            peer: controllerPeer,
            registry: controllerRegistry,
            peerDisplayLabel: "Controller"
        )
        defer {
            Task { @MainActor in
                await hostPeer.stop()
                await controllerPeer.stop()
            }
        }

        try await host.startHost(mode: .qrSecret)
        try await controller.join(code: try XCTUnwrap(host.code))
        try await waitForPairing(host, state: .awaitingUserVerification)
        try await waitForPairing(controller, state: .awaitingUserVerification)

        let hostSAS = try XCTUnwrap(host.shortAuthenticationString)
        let controllerSAS = try XCTUnwrap(controller.shortAuthenticationString)
        XCTAssertEqual(hostSAS, controllerSAS)
        XCTAssertEqual(hostRegistry.peer(deviceId: controllerIdentity.deviceId)?.trustState, .pending)
        XCTAssertEqual(controllerRegistry.peer(deviceId: hostIdentity.deviceId)?.trustState, .pending)

        _ = try host.confirmShortAuthenticationString(hostSAS)
        _ = try controller.confirmShortAuthenticationString(controllerSAS)
        XCTAssertTrue(hostRegistry.isTrusted(deviceId: controllerIdentity.deviceId))
        XCTAssertTrue(controllerRegistry.isTrusted(deviceId: hostIdentity.deviceId))
        XCTAssertEqual(hostRegistry.peer(deviceId: controllerIdentity.deviceId)?.endpointId, controllerPeer.endpointID)
    }

    func testMacPairingModelLoadsPersistentIdentityWithoutStartingEndpoint() throws {
        let identitySecrets = InMemoryMacIdentitySecretStore()
        let identityStore = DeviceIdentityStore(secretStore: identitySecrets)
        let registry = try DeviceRegistry(storage: InMemoryMacDeviceRegistryStorage())

        let firstLaunch = MacPairingModel(identityStore: identityStore, registry: registry)
        let deviceId = try XCTUnwrap(firstLaunch.deviceId)
        let nextLaunch = MacPairingModel(identityStore: identityStore, registry: registry)

        XCTAssertNil(firstLaunch.setupError)
        XCTAssertEqual(nextLaunch.deviceId, deviceId)
        XCTAssertEqual(firstLaunch.transportState, .stopped)
        XCTAssertNil(firstLaunch.inviteCode)
        XCTAssertTrue(firstLaunch.pairedPeers.isEmpty)
    }

    func testPairingInviteCanBeRenderedAsMacQRCode() {
        XCTAssertNotNil(MacPairingCenterView.qrImage(for: "ADPAIR1:invite-payload"))
    }

    private func waitForPairing(
        _ session: AdPairLiveSession,
        state: AdPairLiveSession.State,
        timeout: TimeInterval = 30
    ) async throws {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if session.state == state { return }
            if case .failed(let message) = session.state {
                throw MacPairingTestError.failed(message)
            }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        throw MacPairingTestError.timedOut
    }

    func testBundledWanixShellReachesReadyState() async {
        let runtime = MacWanixRuntime()
        let ready = expectation(description: "Bundled Wanix shell reports ready")
        runtime.onStateChange = { state, _ in
            if state == .running { ready.fulfill() }
        }

        runtime.start(
            workspaceName: "Smoke Workspace",
            deviceName: "Test Mac",
            preferredPort: UInt16.random(in: 20_000...60_000)
        )

        await fulfillment(of: [ready], timeout: 100)
        XCTAssertEqual(runtime.state, .running)
        runtime.stop()
        XCTAssertEqual(runtime.state, .stopped)
    }
}

private final class InMemoryMacIdentitySecretStore: DeviceIdentitySecretStore {
    private var value: Data?

    func load() throws -> Data? { value }
    func save(_ data: Data) throws { value = data }
    func delete() { value = nil }
}

private final class InMemoryMacDeviceRegistryStorage: DeviceRegistryStorage {
    private var value: Data?

    func load() throws -> Data? { value }
    func save(_ data: Data) throws { value = data }
}


private enum MacPairingTestError: Error {
    case failed(String)
    case timedOut
}
