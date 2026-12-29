import XCTest

/// Drives the real app against a real HealAll API running on this Mac, filled
/// by scripts/seed_test_data.py. See ios/README.md for how to start both.
final class HealAllUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-apiBaseURL", "http://localhost:8000"]
    }

    override func tearDown() {
        guard let testRun, testRun.totalFailureCount > 0 else { return }
        snap("failed-\(name.filter { $0.isLetter || $0.isNumber })", audited: false)
        print("SCREEN AT FAILURE\n\(outline(of: app))")
    }

    /// What was on screen, without the nameless boxes that hold it.
    private func outline(of app: XCUIApplication) -> String {
        app.debugDescription.split(separator: "\n").filter { !$0.contains(#/^\s*Other, 0x\w+, \{\{[^}]*\}, \{[^}]*\}\}$/#) }
            .joined(separator: "\n")
    }

    // MARK: Tests, in the order they run

    func test1GuestCanBrowseWithoutAnAccount() throws {
        start(signedOut: true)
        XCTAssertTrue(card("O+ blood needed").waitForExistence(timeout: 20))
        snap("01-guest")
        if try serverHas("/v1/announcements") {
            XCTAssertTrue(app.buttons["Announcements"].waitForExistence(timeout: 10))
            app.buttons["Announcements"].tap()
            XCTAssertTrue(text(containing: "The case page has a new look").waitForExistence(timeout: 10))
            snap("04-guest-announcements")
            back()
            XCTAssertTrue(card("O+ blood needed").waitForExistence(timeout: 10))
        }
        card("O+ blood needed").tap()
        XCTAssertTrue(app.buttons["Sign in to help"].waitForExistence(timeout: 10))
        snap("02-guest-request")
        app.buttons["Sign in to help"].tap()
        XCTAssertTrue(app.buttons["Email me a code"].waitForExistence(timeout: 5))
        snap("03-sign-in")
    }

    func test2MemberUsesEveryScreen() throws {
        start(signedOut: true)
        try signIn("asha@example.com")

        // Feed, search, and a request.
        XCTAssertTrue(card("O+ blood needed").waitForExistence(timeout: 20))
        snap("10-feed")
        if try serverHas("/v1/announcements") { readAnnouncements() }
        if try serverHas("/v1/feed/societies") { filterBySociety() }
        card("O+ blood needed").tap()
        XCTAssertTrue(app.staticTexts["Location"].waitForExistence(timeout: 10))
        snap("11-request")
        app.buttons["help"].tap()
        XCTAssertTrue(app.staticTexts["You can chat as soon as Meera accepts."].waitForExistence(timeout: 10))
        type("Is parking free there?", into: app.textFields["comment"].firstMatch, or: app.textViews["comment"].firstMatch)
        app.buttons["Post comment"].tap()
        XCTAssertTrue(text(containing: "Is parking free there?").waitForExistence(timeout: 10))
        snap("12-offer-and-comment")
        back()

        // Reporting someone, blocking them in the same step, and their posts leaving the feed.
        scroll(to: card("Buy my miracle course"))
        card("Buy my miracle course").tap()
        XCTAssertTrue(app.buttons["More"].waitForExistence(timeout: 10))
        app.buttons["More"].tap()
        app.buttons["Report"].tap()
        XCTAssertTrue(app.buttons["Scam or fraud"].waitForExistence(timeout: 5))
        app.buttons["Scam or fraud"].tap()
        scroll(to: app.switches["Also block Vikram"])
        flip(app.switches["Also block Vikram"])
        snap("13-report")
        app.buttons["Send"].tap()
        XCTAssertTrue(app.staticTexts["Report sent"].waitForExistence(timeout: 10))
        app.buttons["Done"].tap()
        back()
        XCTAssertTrue(card("O+ blood needed").waitForExistence(timeout: 10))
        XCTAssertFalse(card("Buy my miracle course").exists, "A blocked member's request is still in the feed")

        // Verifying: this vote is the third, so the request goes live.
        tab("Verify").tap()
        XCTAssertTrue(app.staticTexts["Wheelchair to borrow for one week"].waitForExistence(timeout: 10))
        snap("20-verify")
        app.buttons["Approve"].firstMatch.tap()
        XCTAssertTrue(text(containing: "is now live").waitForExistence(timeout: 10))

        // Messages: accept a request to talk, then read and send in a chat.
        tab("Messages").tap()
        XCTAssertTrue(app.buttons["Accept"].waitForExistence(timeout: 10))
        snap("30-messages")
        app.buttons["Accept"].tap()
        XCTAssertTrue(app.navigationBars["Farhan Ali"].waitForExistence(timeout: 10))
        back()
        app.staticTexts["Ravi Iyer"].firstMatch.tap()
        XCTAssertTrue(text(containing: "Ohm's law").waitForExistence(timeout: 10))
        type("Yes please, she'd love that.", into: app.textFields["message"].firstMatch, or: app.textViews["message"].firstMatch)
        app.buttons["Send"].tap()
        XCTAssertTrue(text(containing: "she'd love that").waitForExistence(timeout: 10))
        snap("31-chat")
        back()

        // Me: profile, photo, cases, blocked members, rules.
        tab("Me").tap()
        XCTAssertTrue(app.staticTexts["Asha Rao"].waitForExistence(timeout: 10))
        snap("40-me")
        try changePhoto()
        app.buttons["Cases I'm part of"].tap()
        XCTAssertTrue(text(containing: "Tutor for my niece").waitForExistence(timeout: 10))
        text(containing: "Tutor for my niece").tap()
        XCTAssertTrue(app.buttons["Close this case"].waitForExistence(timeout: 10))
        snap("41-case")
        back()
        back()
        app.buttons["Blocked members"].tap()
        XCTAssertTrue(app.staticTexts["Vikram Testcase"].waitForExistence(timeout: 10))
        snap("42-blocked")
        app.buttons["Unblock"].tap()
        XCTAssertTrue(app.staticTexts["Nobody blocked"].waitForExistence(timeout: 10))
        back()
        scroll(to: app.buttons["Help, safety and rules"])
        app.buttons["Help, safety and rules"].tap()
        XCTAssertTrue(app.staticTexts["In an emergency"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Community on WhatsApp"].waitForExistence(timeout: 5))
        snap("43-help")
    }

    func test3StaysSignedInAndOpensFromANotification() throws {
        start() // Still signed in as Asha from the last test: the session is in the Keychain.
        XCTAssertTrue(tab("Me").waitForExistence(timeout: 20))
        tab("Me").tap()
        XCTAssertTrue(app.buttons["Notifications"].waitForExistence(timeout: 10))
        app.buttons["Notifications"].tap()
        app.buttons["Turn on notifications"].tap()
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let allow = springboard.buttons["Allow"]
        if allow.waitForExistence(timeout: 10) { allow.tap() }

        XCUIDevice.shared.press(.home)
        try helper("push", post: [
            "aps": ["alert": ["title": "New message", "body": "Ravi sent you a message"], "sound": "default"],
            "url": "/messages",
        ])
        let banner = springboard.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'Ravi sent you a message'")).firstMatch
        if !banner.waitForExistence(timeout: 10) {
            // A slow machine can miss the banner. It is still in Notification Center.
            springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0))
                .press(forDuration: 0.1, thenDragTo: springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.8)))
        }
        if !banner.waitForExistence(timeout: 10) { print("SCREEN AT FAILURE\n\(outline(of: springboard))") }
        XCTAssertTrue(banner.exists, "The notification never arrived")
        snap("50-notification", of: XCUIScreen.main)
        banner.tap()
        XCTAssertTrue(app.navigationBars["Messages"].waitForExistence(timeout: 15))
    }

    func test4JoinAskAndDeleteAccount() throws {
        start(signedOut: true)
        // The test data opens sign-up on a server that can, and then nobody needs a code.
        try join(code: try serverHas("/v1/public/signup") ? nil : "HEAL-IOSTEST1")
        XCTAssertTrue(app.buttons["ask"].waitForExistence(timeout: 20))

        // Asking for help.
        app.buttons["ask"].tap()
        type("Ride to dialysis on Friday", into: app.textFields["title"].firstMatch, or: app.textViews["title"].firstMatch)
        type("My uncle needs a lift at 7 AM, about 4 km, and back at noon.",
             into: app.textFields["details"].firstMatch, or: app.textViews["details"].firstMatch)
        snap("61-ask")
        let asksWho = try serverHas("/v1/feed/societies")
        if asksWho {
            scroll(to: app.buttons["who-for"])
            app.buttons["who-for"].tap()
            app.buttons["A parent or relative"].tap()
            scroll(to: app.switches["who-consent"])
            flip(app.switches["who-consent"])
            snap("61b-who-for")
        }
        scroll(to: app.buttons["city-row"])
        pickCity("Kolkata")
        scroll(to: app.textFields["pincode"])
        type("Near Sealdah station", into: app.textFields["landmark"])
        type("700014", into: app.textFields["pincode"])
        if asksWho {
            scroll(to: app.textFields["society"])
            type("Banyan Residency", into: app.textFields["society"])
            snap("62b-society")
        }
        scroll(to: app.buttons["send-request"])
        snap("62-ask-where")
        app.buttons["send-request"].tap()
        XCTAssertTrue(text(containing: "Awaiting approval").waitForExistence(timeout: 15))
        if asksWho {
            XCTAssertTrue(text(containing: "Banyan Residency, Kolkata").exists)
            XCTAssertTrue(text(containing: "For someone else (a parent or relative)").exists)
        }
        snap("63-sent")

        // Deleting the account, from inside the app.
        tab("Me").tap()
        scroll(to: app.buttons["Delete account"])
        app.buttons["Delete account"].tap()
        XCTAssertFalse(app.buttons["Delete my account"].isEnabled)
        type("DELETE", into: app.textFields["confirm-delete"])
        snap("64-delete")
        app.buttons["Delete my account"].tap()
        XCTAssertTrue(text(containing: "has been deleted").waitForExistence(timeout: 15))
    }

    func test5DarkModeAndLargeText() throws {
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        XCUIDevice.shared.appearance = .dark
        defer { XCUIDevice.shared.appearance = .light }
        start(signedOut: true)
        XCTAssertTrue(card("O+ blood needed").waitForExistence(timeout: 20))
        snap("70-dark-large-text")
    }

    /// With the bot check on, only people with a code can join in the app.
    func test6JoinWithACodeWhenTheBotCheckIsOn() throws {
        try XCTSkipUnless(try serverHas("/v1/public/signup"), "This server always asks for a code")
        app.launchArguments = ["-apiBaseURL", "http://localhost:8001"]
        start(signedOut: true)
        try join(code: "HEAL-IOSTEST1") {
            XCTAssertTrue(app.buttons["Join without a code on our website"].waitForExistence(timeout: 10))
            snap("65-join-bot-check")
        }
        XCTAssertTrue(app.buttons["ask"].waitForExistence(timeout: 20))
    }

    // MARK: Steps

    /// Fills in the join form, then the code from the email.
    private func join(code: String?, check: () -> Void = {}) throws {
        XCTAssertTrue(app.buttons["Join"].waitForExistence(timeout: 20))
        app.buttons["Join"].tap()
        XCTAssertTrue(app.textFields["invite"].waitForExistence(timeout: 10))
        check()
        if let code {
            type(code, into: app.textFields["invite"])
        } else {
            XCTAssertTrue(text(containing: "You don't need a code").waitForExistence(timeout: 10))
        }
        let now = Int(Date.now.timeIntervalSince1970)
        let email = "new\(now)@example.com"
        type("Kabir Sen", into: app.textFields["Full name"])
        type(email, into: app.textFields["Email"])
        type("9\(String(now).suffix(9))", into: app.textFields["Mobile number"])
        scroll(to: app.buttons["city-row"])
        pickCity("Kolkata")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Age'")).firstMatch.tap()
        app.buttons["25-34"].tap()
        scroll(to: app.switches["agree"])
        flip(app.switches["agree"])
        snap(code == nil ? "60-join-without-a-code" : "60-join")
        scroll(to: app.buttons["Join HealAll"])
        app.buttons["Join HealAll"].tap()
        try enterCode(for: email)
    }

    /// The count goes once they've been seen.
    private func readAnnouncements() {
        XCTAssertTrue(app.buttons["Announcements, 2 new"].waitForExistence(timeout: 10))
        app.buttons["Announcements, 2 new"].tap()
        XCTAssertTrue(text(containing: "The case page has a new look").waitForExistence(timeout: 10))
        snap("14-announcements")
        back()
        XCTAssertTrue(app.buttons["Announcements"].waitForExistence(timeout: 10))
    }

    /// City first, then a society in it, then back to everything.
    private func filterBySociety() {
        XCTAssertTrue(text(containing: "Palm Grove Heights").exists)
        app.buttons["Filter"].tap()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'City'")).firstMatch.tap()
        app.buttons["Pune, Maharashtra"].tap()
        XCTAssertTrue(card("Help filling in a pension form").waitForNonExistence(timeout: 10))
        app.buttons["Filter"].tap()
        let society = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Society'")).firstMatch
        XCTAssertTrue(society.waitForExistence(timeout: 10))
        snap("10b-filter")
        society.tap()
        app.buttons["Palm Grove Heights (1)"].tap()
        XCTAssertTrue(card("O+ blood needed").waitForExistence(timeout: 10))
        snap("10c-one-society")
        app.buttons["Filter"].tap()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'City'")).firstMatch.tap()
        app.buttons["All cities"].tap()
        XCTAssertTrue(card("Help filling in a pension form").waitForExistence(timeout: 10))
    }

    private func start(signedOut: Bool = false) {
        if signedOut { app.launchArguments.append("-resetSession") }
        app.launch()
        if signedOut { app.launchArguments.removeLast() }
    }

    private func signIn(_ email: String) throws {
        XCTAssertTrue(app.buttons["Sign in"].waitForExistence(timeout: 20))
        app.buttons["Sign in"].tap()
        type(email, into: app.textFields["Email"])
        app.buttons["Email me a code"].tap()
        try enterCode(for: email)
    }

    private func enterCode(for email: String) throws {
        let field = app.textFields["code"]
        XCTAssertTrue(field.waitForExistence(timeout: 15))
        var code: String?
        for _ in 0..<20 where code == nil {
            code = try? helper("code?email=\(email)")
            if code == nil { Thread.sleep(forTimeInterval: 0.5) }
        }
        field.tap()
        field.typeText(try XCTUnwrap(code, "No sign-in code was sent to \(email)")) // The sixth digit submits it.
    }

    private func changePhoto() throws {
        app.buttons["Change your photo"].tap()
        app.buttons["Choose from your photos"].tap()
        let photo = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo'")).firstMatch
        XCTAssertTrue(photo.waitForExistence(timeout: 20))
        // The picker is another process, which reports its photos as not tappable.
        photo.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(app.buttons["Change your photo"].waitForExistence(timeout: 20))
        Thread.sleep(forTimeInterval: 4)
        XCTAssertFalse(text(containing: "couldn't").exists)
        snap("44-new-photo")
    }

    private func pickCity(_ city: String) {
        app.buttons["city-row"].tap()
        let search = app.searchFields["Search cities"]
        XCTAssertTrue(search.waitForExistence(timeout: 10))
        type(city, into: search)
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "\(city), ")).firstMatch.tap()
    }

    // MARK: Finding things

    private func card(_ title: String) -> XCUIElement {
        app.descendants(matching: .any)
            .matching(NSPredicate(format: "identifier == 'post-card' AND label CONTAINS %@", title)).firstMatch
    }

    private func text(containing part: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    private func tab(_ name: String) -> XCUIElement { app.tabBars.buttons[name] }

    private func back() { app.navigationBars.buttons.element(boundBy: 0).tap() }

    private func type(_ text: String, into field: XCUIElement, or other: XCUIElement? = nil) {
        var target = field
        if !field.waitForExistence(timeout: 5), let other { target = other }
        XCTAssertTrue(target.waitForExistence(timeout: 5), "No field to type \(text) into")
        target.tap()
        target.typeText(text)
        let arrived = expectation(
            for: NSPredicate { field, _ in ((field as? XCUIElement)?.value as? String)?.contains(text) == true },
            evaluatedWith: target)
        wait(for: [arrived], timeout: 10)
    }

    /// Taps the switch itself: a tap on its label doesn't change it.
    private func flip(_ toggle: XCUIElement) {
        let inner = toggle.switches.firstMatch
        (inner.exists ? inner : toggle).tap()
        // A slow machine reports the new value a moment later.
        let on = expectation(for: NSPredicate(format: "value == '1'"), evaluatedWith: toggle)
        wait(for: [on], timeout: 5)
    }

    private func scroll(to element: XCUIElement) {
        for _ in 0..<20 where !(element.exists && element.isHittable && !isBehindKeyboard(element, margin: 45)) {
            // A short drag, so nothing is scrolled past, that starts above the keyboard.
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.45))
                .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)))
        }
        XCTAssertTrue(
            element.exists && element.isHittable && !isBehindKeyboard(element), "Couldn't scroll to \(element)")
        // A tap while the list is still gliding only stops it, so wait until the element rests.
        var last = CGRect.null
        for _ in 0..<20 where element.frame != last {
            last = element.frame
            Thread.sleep(forTimeInterval: 0.25)
        }
    }

    /// `isHittable` says yes for something behind the keyboard, and a tap there types a letter instead.
    /// The margin leaves room for the bar of suggestions above the keys.
    private func isBehindKeyboard(_ element: XCUIElement, margin: CGFloat = 0) -> Bool {
        let keyboard = app.keyboards.firstMatch
        guard keyboard.exists, element.frame.midY > keyboard.frame.minY - margin else { return false }
        print("TEST KEYBOARD at \(keyboard.frame) covers \(element.identifier) at \(element.frame)")
        return true
    }

    // MARK: Helpers

    /// Some screens show only with a server that supports them. Asking the server,
    /// not looking at the screen, means a screen that goes missing still fails.
    private func serverHas(_ path: String) throws -> Bool {
        let schema = try fetch(URLRequest(url: URL(string: "http://127.0.0.1:8000/openapi.json")!))
        let paths = (try JSONSerialization.jsonObject(with: Data(schema.utf8)) as? [String: Any])?["paths"] as? [String: Any]
        return try XCTUnwrap(paths, "The API didn't describe itself")[path] != nil
    }

    @discardableResult
    private func helper(_ path: String, post body: [String: Any]? = nil) throws -> String {
        var request = URLRequest(url: URL(string: "http://127.0.0.1:8099/\(path)")!)
        if let body {
            request.httpMethod = "POST"
            request.timeoutInterval = 140 // `simctl push` is slow on a busy machine.
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        return try fetch(request)
    }

    private func fetch(_ request: URLRequest) throws -> String {
        var result: Result<String, Error> = .failure(URLError(.timedOut))
        let done = expectation(description: request.url?.path ?? "answer")
        URLSession.shared.dataTask(with: request) { data, response, error in
            if let error {
                result = .failure(error)
            } else if (response as? HTTPURLResponse)?.statusCode == 200 {
                result = .success(String(decoding: data ?? Data(), as: UTF8.self))
            } else {
                result = .failure(URLError(.badServerResponse))
            }
            done.fulfill()
        }.resume()
        wait(for: [done], timeout: 150)
        return try result.get()
    }

    /// Runs Apple's accessibility audit on the screen, then saves a picture of it.
    private func snap(_ name: String, of screen: XCUIScreenshotProviding? = nil, audited: Bool = true) {
        if screen == nil, audited {
            // Only the checks that leave the screen as it is: the text-size ones resize and scroll it.
            try? app.performAccessibilityAudit(for: [.contrast, .hitRegion, .sufficientElementDescription, .trait]) { issue in
                print("TEST AUDIT \(name): \(issue.compactDescription) | \(issue.element?.debugDescription.prefix(160) ?? "")")
                // Contrast is judged through glass bars and scrolled-under text, so it is reported, not failed.
                // Plain containers are Apple's own, such as the keyboard's suggestion bar.
                return issue.auditType == .contrast || issue.element?.elementType == .other
            }
        }
        let shot = (screen ?? app).screenshot()
        let attachment = XCTAttachment(screenshot: shot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let folder = ProcessInfo.processInfo.environment["SCREENSHOT_DIR"] {
            try? shot.pngRepresentation.write(to: URL(fileURLWithPath: folder).appendingPathComponent("\(name).png"))
        }
    }
}
