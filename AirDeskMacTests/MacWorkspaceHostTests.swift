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
            hostName: "Test Mac"
        )
        model.createWorkspace(named: "   \n ")

        XCTAssertNil(model.workspace)
        XCTAssertEqual(model.errorMessage, "Enter a workspace name.")
    }
}
