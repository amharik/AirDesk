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
