import XCTest
@testable import AirDesk

@MainActor
final class CoreCutoverTests: XCTestCase {
    func testNativeIsTheDefaultAndNeverFallsBack() {
        for feature in CoreFeature.allCases {
            let selection = CoreCutoverPolicy.resolve(
                feature: feature,
                requested: .native,
                movementAvailable: true
            )
            XCTAssertEqual(selection.active, .native)
            XCTAssertEqual(selection.reason, .none)
            XCTAssertFalse(selection.isFallback)
        }
    }

    func testRequestedCorePathsRespectReviewAndBindingGates() {
        XCTAssertEqual(
            CoreCutoverPolicy.resolve(feature: .movement, requested: .core, movementAvailable: true).active,
            .core
        )
        XCTAssertEqual(
            CoreCutoverPolicy.resolve(feature: .movement, requested: .core, movementAvailable: false).reason,
            .bindingUnavailable
        )
        XCTAssertEqual(
            CoreCutoverPolicy.resolve(feature: .envelope, requested: .core).reason,
            .bindingUnavailable
        )
        XCTAssertEqual(
            CoreCutoverPolicy.resolve(feature: .pairing, requested: .core).reason,
            .independentReviewRequired
        )
        XCTAssertEqual(
            CoreCutoverPolicy.resolve(feature: .sync, requested: .core).active,
            .core
        )
        XCTAssertEqual(
            CoreCutoverPolicy.resolve(feature: .sync, requested: .core, syncAvailable: false).reason,
            .bindingUnavailable
        )
        XCTAssertTrue(
            CoreCutoverPolicy.resolve(feature: .pairing, requested: .core).isFallback
        )
    }

    func testCoreFilterAppliesWhileNativeBackendPassesThrough() {
        let passthrough = AdaptivePointerFilter(backend: .native)
        let raw = passthrough.filter(x: 0.15, y: 0.25, timestamp: 1.0 / 120.0)
        XCTAssertEqual(raw.x, 0.15, accuracy: 1e-12)
        XCTAssertEqual(raw.y, 0.25, accuracy: 1e-12)
        XCTAssertFalse(passthrough.didFallback)

        let core = AdaptivePointerFilter(backend: .core)
        let first = core.filter(x: 0.15, y: 0.25, timestamp: 1.0 / 120.0)
        XCTAssertEqual(first.x, 0.15, accuracy: 1e-9)
        XCTAssertEqual(first.y, 0.25, accuracy: 1e-9)
        XCTAssertFalse(core.didFallback)

        let second = core.filter(x: 0.35, y: 0.55, timestamp: 2.0 / 120.0)
        XCTAssertLessThan(abs(second.x - 0.35), 0.2)
        core.reset()
        XCTAssertFalse(core.didFallback)
    }

    func testCorePathsPersistAndReset() {
        let suiteName = "CoreCutoverTests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let settings = AppSettings(defaults: defaults)
        XCTAssertEqual(settings.corePath(for: .movement), .native)
        settings.setCorePath(.core, for: .movement)
        settings.setCorePath(.core, for: .pairing)

        let reloaded = AppSettings(defaults: defaults)
        XCTAssertEqual(reloaded.corePath(for: .movement), .core)
        XCTAssertEqual(reloaded.coreSelection(for: .movement).active, .core)
        XCTAssertEqual(reloaded.coreSelection(for: .pairing).active, .native)
        XCTAssertEqual(reloaded.coreSelection(for: .pairing).reason, .independentReviewRequired)

        reloaded.reset()
        XCTAssertEqual(reloaded.corePath(for: .movement), .native)
        XCTAssertEqual(reloaded.corePath(for: .pairing), .native)
    }
}
