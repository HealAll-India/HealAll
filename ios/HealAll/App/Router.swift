import SwiftUI

/// A screen that can be pushed inside any tab.
enum Route: Hashable {
    case post(UUID)
    case conversation(UUID)
    case member(UUID)
    case myRequests
    case cases
    case helpCase(UUID)
    case announcements

    @MainActor @ViewBuilder var screen: some View {
        switch self {
        case .post(let id): PostView(id: id)
        case .conversation(let id): ChatView(id: id)
        case .member(let id): MemberView(id: id)
        case .myRequests: MyRequestsView()
        case .cases: CasesView()
        case .helpCase(let id): CaseView(id: id)
        case .announcements: AnnouncementsView()
        }
    }
}

/// Which tab and screens are open. Notifications, links and the Home Screen
/// quick action all go through here.
@MainActor @Observable
final class Router {
    static let shared = Router()

    enum Tab: Hashable { case feed, verify, messages, me }

    /// Where a HealAll link leads.
    enum Destination: Equatable {
        case ask
        case tab(Tab)
        case screen(Tab, Route)
    }

    var tab: Tab = .feed
    var asking = false
    private var paths: [Tab: [Route]] = [:]

    func path(for tab: Tab) -> Binding<[Route]> {
        Binding { self.paths[tab] ?? [] } set: { self.paths[tab] = $0 }
    }

    func push(_ route: Route) { paths[tab, default: []].append(route) }

    func reset() {
        tab = .feed
        asking = false
        paths = [:]
    }

    func open(_ path: String) {
        switch Self.destination(for: path) {
        case .ask: asking = true
        case .tab(let tab): show(tab, [])
        case .screen(let tab, let route): show(tab, [route])
        case nil: break
        }
    }

    private func show(_ tab: Tab, _ path: [Route]) {
        asking = false
        self.tab = tab
        paths[tab] = path
    }

    /// Reads the website's paths, which the server also puts in notifications.
    /// Anything else is ignored.
    nonisolated static func destination(for path: String) -> Destination? {
        let parts = path.split(separator: "?")[safe: 0]?.split(separator: "/").map(String.init) ?? []
        let id = parts[safe: 1].flatMap(UUID.init(uuidString:))
        switch (parts.first, parts.count, id) {
        case (nil, _, _), ("feed", 1, _): return .tab(.feed)
        case ("verify", 1, _): return .tab(.verify)
        case ("messages", 1, _): return .tab(.messages)
        case ("profile", 1, _): return .tab(.me)
        case ("cases", 1, _): return .screen(.me, .cases)
        case ("announcements", 1, _): return .screen(.feed, .announcements)
        case ("posts", 2, _) where parts[1] == "new": return .ask
        case ("posts", 2, let id?): return .screen(.feed, .post(id))
        case ("messages", 2, let id?): return .screen(.messages, .conversation(id))
        case ("cases", 2, let id?): return .screen(.me, .helpCase(id))
        default: return nil
        }
    }
}

extension Collection {
    subscript(safe index: Index) -> Element? { indices.contains(index) ? self[index] : nil }
}
