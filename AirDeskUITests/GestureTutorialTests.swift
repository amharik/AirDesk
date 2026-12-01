import XCTest

final class GestureTutorialTests: XCTestCase {
    func testHelpMenuShowsGestureTutorialAndDismissalClosesIt() throws {
        let app = XCUIApplication()
        app.launchArguments = [
            "-AirDeskAutoDemo",
            "-AirDeskUITestProbe"
        ]
        app.launch()

        let sessionMenu = app.buttons["Session menu"]
        XCTAssertTrue(sessionMenu.waitForExistence(timeout: 150), app.debugDescription)
        sessionMenu.tap()

        let previewDesktop = app.buttons["Preview Desktop"]
        XCTAssertTrue(previewDesktop.waitForExistence(timeout: 15), app.debugDescription)
        previewDesktop.tap()

        let helpButton = app.webViews.buttons["Help"].firstMatch
        XCTAssertTrue(helpButton.waitForExistence(timeout: 60), app.debugDescription)
        helpButton.tap()

        let showGestures = app.webViews.buttons["Show Gestures"].firstMatch
        XCTAssertTrue(showGestures.waitForExistence(timeout: 10), app.debugDescription)
        showGestures.tap()

        let tutorial = app.webViews.otherElements["AirDesk gestures"].firstMatch
        XCTAssertTrue(tutorial.waitForExistence(timeout: 10), app.debugDescription)

        let gotIt = app.webViews.buttons["Got it"].firstMatch
        XCTAssertTrue(gotIt.waitForExistence(timeout: 10), app.debugDescription)
        gotIt.tap()

        XCTAssertTrue(tutorial.waitForNonExistence(timeout: 10), "gesture tutorial should dismiss")
    }

    func testUITestProbeLaunchesSkipTheFirstLaunchOverlay() throws {
        let app = XCUIApplication()
        app.launchArguments = [
            "-AirDeskAutoDemo",
            "-AirDeskUITestProbe"
        ]
        app.launch()

        let sessionMenu = app.buttons["Session menu"]
        XCTAssertTrue(sessionMenu.waitForExistence(timeout: 150), app.debugDescription)
        sessionMenu.tap()

        let previewDesktop = app.buttons["Preview Desktop"]
        XCTAssertTrue(previewDesktop.waitForExistence(timeout: 15), app.debugDescription)
        previewDesktop.tap()

        let helpButton = app.webViews.buttons["Help"].firstMatch
        XCTAssertTrue(helpButton.waitForExistence(timeout: 60), app.debugDescription)

        let tutorial = app.webViews.otherElements["AirDesk gestures"].firstMatch
        XCTAssertFalse(tutorial.exists, "probe launches must not auto-show the gesture tutorial")
    }
}
