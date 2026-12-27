import XCTest

@testable import HealAll

final class CoreTests: XCTestCase {
    // MARK: Dates

    func testReadsPythonTimestamps() throws {
        let expected = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-12-24T10:15:30Z"))
        for text in ["2026-12-24T10:15:30Z", "2026-12-24T10:15:30+00:00", "2026-12-24T15:45:30+05:30", "2026-12-24T10:15:30"] {
            XCTAssertEqual(APICoding.parseDate(text), expected, text)
        }
        let precise = try XCTUnwrap(APICoding.parseDate("2026-12-24T10:15:30.250000+00:00"))
        XCTAssertEqual(precise.timeIntervalSince(expected), 0.25, accuracy: 0.001)
        XCTAssertNil(APICoding.parseDate("yesterday"))
    }

    func testRelativeTimes() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        XCTAssertEqual(Format.relative(now.addingTimeInterval(30), now: now), "Just now")
        XCTAssertEqual(Format.relative(now.addingTimeInterval(-300), now: now), "5m ago")
        XCTAssertEqual(Format.relative(now.addingTimeInterval(-7200), now: now), "2h ago")
        XCTAssertEqual(Format.relative(now.addingTimeInterval(-3 * 86400), now: now), "3d ago")
    }

    // MARK: What people type

    func testIndianPhones() {
        for typed in ["98765 43210", "098765-43210", "+91 98765 43210", "91 9876543210"] {
            XCTAssertEqual(Format.indianPhone(typed), "+919876543210", typed)
        }
        for typed in ["12345", "+1 415 555 0100 22", ""] { XCTAssertNil(Format.indianPhone(typed), typed) }
    }

    func testInitials() {
        XCTAssertEqual("Asha Rao".initials, "AR")
        XCTAssertEqual("Asha Kumari Rao".initials, "AR")
        XCTAssertEqual("Asha".initials, "A")
        XCTAssertEqual("".initials, "?")
    }

    func testCities() {
        XCTAssertGreaterThan(StateCities.places.count, 1000)
        XCTAssertEqual(StateCities.match(city: "mumbai", state: "Maharashtra"), "Mumbai, Maharashtra")
        XCTAssertNil(StateCities.match(city: "Cupertino", state: "CA"))
    }

    func testPlaces() {
        XCTAssertEqual(Format.place(society: "Lotus Court", city: "Pune"), "Lotus Court, Pune")
        XCTAssertEqual(Format.place(society: nil, city: "Pune"), "Pune")
    }

    func testSocietySuggestions() {
        let names = ["Palm Grove Heights", "Lotus Court"]
        for typed in ["palm", "PalmGrove", "Palm Groove Hts"] {
            XCTAssertEqual(SocietySection.suggestions(for: typed, from: names), ["Palm Grove Heights"], typed)
        }
        for typed in ["", "p", "Palm Grove Heights", "Rose Villas"] {
            XCTAssertEqual(SocietySection.suggestions(for: typed, from: names), [], typed)
        }
    }

    /// Requests from a server without societies still open, and one asked for
    /// yourself sends nothing about anyone else.
    func testOldServersAndPlainRequests() throws {
        let old = Data(#"{"id":"6F9619FF-8B86-D011-B42D-00C04FC964FF","title":"t","description":"d","category":"urgent","urgency":"high","city":"Pune","status":"active","author":{"id":"6F9619FF-8B86-D011-B42D-00C04FC964FF","name":"A","verification_level":1},"created_at":"2026-12-24T10:15:30Z"}"#.utf8)
        let post = try APICoding.decoder.decode(PostSummary.self, from: old)
        XCTAssertEqual(post.place, "Pune")
        XCTAssertNil(post.forSomeoneElse)
        let sent = String(decoding: try APICoding.encoder.encode(PostDraft()), as: UTF8.self)
        XCTAssertFalse(sent.contains("on_behalf_of"))
        XCTAssertFalse(sent.contains("society"))
    }

    // MARK: Links

    func testLinksOpenTheRightScreen() {
        let id = UUID()
        XCTAssertEqual(Router.destination(for: "/posts/\(id.path)"), .screen(.feed, .post(id)))
        XCTAssertEqual(Router.destination(for: "/messages/\(id.path)?x=1"), .screen(.messages, .conversation(id)))
        XCTAssertEqual(Router.destination(for: "/cases/\(id.path)"), .screen(.me, .helpCase(id)))
        XCTAssertEqual(Router.destination(for: "/messages"), .tab(.messages))
        XCTAssertEqual(Router.destination(for: "/posts/new"), .ask)
        XCTAssertEqual(Router.destination(for: "/"), .tab(.feed))
        for path in ["/posts/not-an-id", "https://example.com/posts", "/admin/dashboard"] {
            XCTAssertNil(Router.destination(for: path), path)
        }
    }

    // MARK: The API's answers

    func testValidationErrorsNameTheField() throws {
        let field = Data(#"{"error":{"code":"VALIDATION_ERROR","message":"Request validation failed","details":[{"field":"body.age_range","message":"Input should be '18-24'"}]}}"#.utf8)
        XCTAssertEqual(APIClient.envelope(field)?.readableMessage, "Age range: Input should be '18-24'")
        let own = Data(#"{"error":{"code":"VALIDATION_ERROR","message":"x","details":[{"field":"body.age_range","message":"Value error, HealAll is for people 18 and over."}]}}"#.utf8)
        XCTAssertEqual(APIClient.envelope(own)?.readableMessage, "HealAll is for people 18 and over.")
        XCTAssertNil(APIClient.envelope(Data("<html>502</html>".utf8)))
    }

    func testReadsTheRefreshCookie() throws {
        let url = URL(string: "https://api.healallindia.com")!
        let response = try XCTUnwrap(HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: [
            "Set-Cookie": "healall_refresh=abc.def-123; HttpOnly; Max-Age=2592000; Path=/; SameSite=lax; Secure",
        ]))
        XCTAssertEqual(APIClient.refreshToken(in: response, for: url), "abc.def-123")
    }

    func testTokenExpiry() {
        func token(_ expiry: Int) -> String {
            let payload = Data(#"{"sub":"x","exp":\#(expiry)}"#.utf8).base64EncodedString()
                .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
                .replacingOccurrences(of: "=", with: "")
            return "h.\(payload).s"
        }
        let now = Date(timeIntervalSince1970: 1_000_000)
        XCTAssertTrue(APIClient.isExpiring(token(1_000_010), now: now))
        XCTAssertFalse(APIClient.isExpiring(token(1_000_600), now: now))
        XCTAssertFalse(APIClient.isExpiring("opaque", now: now))
    }

    func testProfilePhotoIsASmallSquareJPEG() throws {
        let big = UIGraphicsImageRenderer(size: CGSize(width: 1200, height: 800)).image {
            UIColor.green.setFill()
            $0.fill(CGRect(x: 0, y: 0, width: 1200, height: 800))
        }
        let data = try XCTUnwrap(big.profileJPEG())
        let image = try XCTUnwrap(UIImage(data: data))
        XCTAssertEqual(image.size, CGSize(width: 640, height: 640))
        XCTAssertLessThan(data.count, 5 * 1024 * 1024)
    }
}
