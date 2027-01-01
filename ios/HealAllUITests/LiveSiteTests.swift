import XCTest

/// Signed out, against the live site: does the app start, keep requests to
/// members and offer the way in? It only reads, and only runs when the iOS CI
/// workflow is started by hand with "live" ticked.
final class LiveSiteTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["LIVE"] == "1", "Only for the live check")
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-resetSession"] // No -apiBaseURL, so this is the live API.
    }

    func testGuestSeesNoRequestsOnTheLiveSite() {
        app.launch()
        XCTAssertTrue(app.staticTexts["Requests are for members"].waitForExistence(timeout: 40))
        XCTAssertFalse(app.descendants(matching: .any).matching(identifier: "post-card").firstMatch.exists)
        checkSignInOpens()
        print("TEST LIVE guest: no requests shown, sign-in opens, nothing sent")
    }

    func testStartsWhenTheServerIsUnreachable() {
        app.launchArguments += ["-apiBaseURL", "http://localhost:9"]
        app.launch()
        XCTAssertTrue(app.staticTexts["Requests are for members"].waitForExistence(timeout: 40))
        checkSignInOpens()
        print("TEST LIVE unreachable server: the app still starts")
    }

    private func checkSignInOpens() {
        app.buttons["Sign in"].tap()
        XCTAssertTrue(app.buttons["Email me a code"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["Email me a code"].isEnabled, "Nothing can be sent before an email is typed")
    }
}
