import XCTest

@testable import AirDesk

@MainActor
final class AppSettingsBrowserVideoTests: XCTestCase {
    func testBrowserVideoDefaultsOffAndPersists() {
        let suiteName = "AppSettingsBrowserVideoTests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let settings = AppSettings(defaults: defaults)
        XCTAssertFalse(settings.browserVideoEnabled)

        settings.browserVideoEnabled = true
        let reloaded = AppSettings(defaults: defaults)
        XCTAssertTrue(reloaded.browserVideoEnabled)
    }

    func testResetClearsBrowserVideo() {
        let suiteName = "AppSettingsBrowserVideoTests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let settings = AppSettings(defaults: defaults)
        settings.browserVideoEnabled = true
        settings.reset()
        XCTAssertFalse(settings.browserVideoEnabled)
        let reloaded = AppSettings(defaults: defaults)
        XCTAssertFalse(reloaded.browserVideoEnabled)
    }
}
