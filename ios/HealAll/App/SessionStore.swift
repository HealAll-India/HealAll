import SwiftUI
import UserNotifications

/// Who is signed in, whom they blocked, and the counts on the tabs.
@MainActor @Observable
final class SessionStore {
    static let shared = SessionStore()

    private(set) var user: UserInfo?
    private(set) var blocked: Set<UUID> = []
    private(set) var voteCount = 0
    var requestCount = 0
    /// Announcements not seen yet. Nil until the server answers, which also
    /// hides the button while a server doesn't have announcements.
    var newsCount: Int?
    /// Shown on the signed-out screen: "session ended", "account deleted".
    var farewell: String?

    var isSignedIn: Bool { user != nil }

    private init() {
        user = SessionVault.shared.current?.user
        NotificationCenter.default.addObserver(forName: .sessionEnded, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated {
                Self.shared.forget(farewell: "Your session has ended. Please sign in again.")
            }
        }
    }

    func start(_ session: StoredSession) {
        SessionVault.shared.save(session)
        Router.shared.reset()
        farewell = nil
        user = session.user
    }

    func signOut() async {
        await PushService.shared.unregister()
        try? await API.signOut()
        forget()
    }

    func deleteAccount() async throws {
        try await API.deleteAccount()
        forget(farewell: "Your account and everything in it has been deleted.")
    }

    private func forget(farewell: String? = nil) {
        SessionVault.shared.clear()
        user = nil
        blocked = []
        voteCount = 0
        requestCount = 0
        newsCount = nil
        self.farewell = farewell
        Router.shared.reset()
        UNUserNotificationCenter.current().setBadgeCount(0)
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
    }

    func refresh() async {
        guard isSignedIn else { return }
        async let blocks = try? API.blockedMembers()
        async let requests = try? API.messageRequests()
        async let queue = try? API.voteQueue()
        async let news = try? API.unreadAnnouncements()
        if let blocks = await blocks { blocked = Set(blocks.map(\.blockedUserId)) }
        if let requests = await requests { requestCount = requests.count }
        if let queue = await queue { voteCount = queue.total }
        if let news = await news { newsCount = news }
    }

    func voted() { voteCount = max(0, voteCount - 1) }

    // MARK: Blocking

    /// Blocks a member. Everything of theirs leaves this member's screens at once.
    func block(_ id: UUID, name: String) async throws {
        do {
            try await API.block(id)
        } catch let error as APIError where error.status == 409 {
            // Already blocked, perhaps on the website.
        }
        blocked.insert(id)
        BlockedNames.set(name, for: id)
    }

    func unblock(_ id: UUID) async throws {
        try await API.unblock(id)
        blocked.remove(id)
        BlockedNames.set(nil, for: id)
    }
}

/// The API lists blocked members by id only and won't open their profiles, so
/// the names are remembered on this phone to make unblocking possible.
enum BlockedNames {
    private static let key = "blockedNames"

    static func name(for id: UUID) -> String? {
        (UserDefaults.standard.dictionary(forKey: key) as? [String: String])?[id.path]
    }

    static func set(_ name: String?, for id: UUID) {
        var names = UserDefaults.standard.dictionary(forKey: key) as? [String: String] ?? [:]
        names[id.path] = name
        UserDefaults.standard.set(names, forKey: key)
    }
}
