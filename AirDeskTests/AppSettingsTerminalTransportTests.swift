import XCTest
@testable import AirDesk

@MainActor
final class AppSettingsTerminalTransportTests: XCTestCase {
    func testTransportDefaultsToSSHAndPersists() {
        let suiteName = "AppSettingsTerminalTransportTests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let settings = AppSettings(defaults: defaults)
        XCTAssertEqual(settings.remoteTerminalTransport, .ssh)
        XCTAssertFalse(settings.terminalHostEnabled)
        XCTAssertEqual(settings.remoteTerminalProfile.transport, .ssh)

        settings.remoteTerminalTransport = .airdeskd
        settings.terminalHostEnabled = true
        let reloaded = AppSettings(defaults: defaults)
        XCTAssertEqual(reloaded.remoteTerminalTransport, .airdeskd)
        XCTAssertTrue(reloaded.terminalHostEnabled)
    }

    func testResetRestoresTheTransportDefaults() {
        let suiteName = "AppSettingsTerminalTransportTests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let settings = AppSettings(defaults: defaults)
        settings.remoteTerminalTransport = .airdeskd
        settings.terminalHostEnabled = true
        settings.reset()
        XCTAssertEqual(settings.remoteTerminalTransport, .ssh)
        XCTAssertFalse(settings.terminalHostEnabled)
        let reloaded = AppSettings(defaults: defaults)
        XCTAssertEqual(reloaded.remoteTerminalTransport, .ssh)
        XCTAssertFalse(reloaded.terminalHostEnabled)
    }
}
