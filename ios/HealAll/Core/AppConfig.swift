import Foundation

/// Addresses the app talks to and shows.
enum AppConfig {
    /// The API. Debug builds can point elsewhere with the launch argument
    /// `-apiBaseURL http://localhost:8000`; release builds always use production.
    static let apiBaseURL: URL = {
        #if DEBUG
        if let override = UserDefaults.standard.string(forKey: "apiBaseURL"), let url = URL(string: override) {
            return url
        }
        #endif
        return URL(string: "https://api.healallindia.com")!
    }()

    static let siteURL = URL(string: "https://healallindia.com")!
    static let supportEmail = "hello@healallindia.com"

    /// Whether the website's community page, which leads to the WhatsApp group,
    /// is live. Keep in step with COMMUNITY_GROUP_LINK in
    /// frontend/lib/data/community.ts: without a link there, the page is a 404.
    static let communityIsOpen = true

    static func page(_ path: String) -> URL { siteURL.appending(path: path) }

    static func postURL(_ id: UUID) -> URL { page("posts/\(id.uuidString.lowercased())") }

    static func caseURL(_ id: UUID) -> URL { page("cases/\(id.uuidString.lowercased())") }

    static func mailto(subject: String) -> URL {
        var parts = URLComponents()
        parts.scheme = "mailto"
        parts.path = supportEmail
        parts.queryItems = [URLQueryItem(name: "subject", value: subject)]
        return parts.url!
    }
}
