import XCTest

/// Signed out, against the live site: does the app start, load what is there
/// and explain itself when it can't? It only reads, and only runs when the
/// iOS CI workflow is started by hand with "live" ticked.
///
/// These are real members' requests, so it saves no pictures and prints no
/// text from the screen, only counts.
final class LiveSiteTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["LIVE"] == "1", "Only for the live check")
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-resetSession"] // No -apiBaseURL, so this is the live API.
    }

    private var cards: XCUIElementQuery { app.descendants(matching: .any).matching(identifier: "post-card") }
    private var failure: XCUIElement { app.staticTexts["Couldn't load this"] }
    private var empty: XCUIElement { app.staticTexts["No open requests"] }

    /// Waits for the list to settle, and fails if the app says it couldn't load.
    private func settle(_ step: String) {
        let deadline = Date.now.addingTimeInterval(40)
        while Date.now < deadline, !cards.firstMatch.exists, !empty.exists, !failure.exists { usleep(500_000) }
        XCTAssertFalse(failure.exists, "\(step): the app said it couldn't load")
        XCTAssertTrue(cards.firstMatch.exists || empty.exists, "\(step): neither requests nor the empty message")
        print("TEST LIVE \(step): \(empty.exists ? "no open requests" : "\(cards.count) requests on screen")")
    }

    func testGuestBrowsesTheLiveSite() {
        let start = Date.now
        app.launch()
        settle("first load")
        print("TEST LIVE first load took \(Int(Date.now.timeIntervalSince(start))) s including launch")

        for category in ["Support", "Urgent", "All"] {
            app.buttons[category].firstMatch.tap()
            Thread.sleep(forTimeInterval: 2)
            settle(category)
        }
        if cards.firstMatch.exists {
            cards.firstMatch.tap()
            XCTAssertTrue(app.buttons["Verified"].waitForExistence(timeout: 20) || app.buttons["ID verified"].exists
                || app.buttons["Share…"].exists, "The request's own screen didn't load")
            XCTAssertFalse(failure.exists, "The request's own screen couldn't load")
            print("TEST LIVE request screen: loaded")
            app.buttons["Sign in to help"].tap()
        } else {
            app.buttons["Sign in"].tap()
        }
        XCTAssertTrue(app.buttons["Email me a code"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["Email me a code"].isEnabled, "Nothing can be sent before an email is typed")
        print("TEST LIVE sign-in screen: shown, nothing sent")
    }

    func testExplainsItselfWhenTheServerIsUnreachable() {
        app.launchArguments += ["-apiBaseURL", "http://localhost:9"]
        app.launch()
        XCTAssertTrue(failure.waitForExistence(timeout: 40))
        XCTAssertTrue(app.staticTexts["We can't reach HealAll right now. Check your connection and try again."].exists)
        XCTAssertTrue(app.buttons["Try again"].exists)
        XCTAssertTrue(app.buttons["Sign in"].exists)
        print("TEST LIVE unreachable server: explained, with a way to retry")
    }
}
