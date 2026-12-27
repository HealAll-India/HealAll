import SwiftUI

/// The megaphone above the feed. Members also see how many are unread.
struct AnnouncementsButton: View {
    @Environment(SessionStore.self) private var session

    var body: some View {
        if let count = session.newsCount {
            NavigationLink(value: Route.announcements) {
                Image(systemName: "megaphone")
                    .overlay(alignment: .topTrailing) {
                        if count > 0 {
                            Text(count > 9 ? "9+" : "\(count)")
                                .font(.caption2.weight(.bold))
                                .foregroundStyle(.white)
                                .padding(.horizontal, 5)
                                .frame(minWidth: 17, minHeight: 17)
                                .background(Color.red, in: .capsule)
                                .fixedSize()
                                .offset(x: 9, y: -8)
                        }
                    }
            }
            .accessibilityLabel(count > 0 ? "Announcements, \(count) new" : "Announcements")
        }
    }
}

/// News from the HealAll team, pinned first. Admins post it on the website.
struct AnnouncementsView: View {
    @Environment(SessionStore.self) private var session
    @State private var news: Loadable<[Announcement]> = .loading
    /// What was new when the screen opened keeps its label until it closes.
    @State private var newIDs: Set<UUID> = []
    @State private var nextPage: Int?
    @State private var error: String?

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 14) {
                ErrorNotice(text: error)
                switch news {
                case .loading: ProgressView().padding(60)
                case .failed(let message): LoadFailure(message: message, retry: load)
                case .loaded(let all) where all.isEmpty:
                    ContentUnavailableView(
                        "No announcements yet", systemImage: "megaphone",
                        description: Text("When the HealAll team has news, you'll find it here."))
                case .loaded(let all):
                    ForEach(all) { AnnouncementCard(item: $0, isNew: newIDs.contains($0.id)) }
                    if nextPage != nil {
                        AsyncButton("Show older") { await loadMore() }.buttonStyle(.healSecondary)
                    }
                }
            }
            .padding()
        }
        .background(Theme.background)
        .navigationTitle("Announcements")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
    }

    private func load() async {
        do {
            let page = try await API.announcements(signedIn: session.isSignedIn)
            error = nil
            newIDs.formUnion(page.items.filter(\.isNew).map(\.id))
            news = .loaded(page.items)
            nextPage = page.hasNext ? 2 : nil
            // If this fails, the count only shows again next time.
            if session.isSignedIn, let latest = page.latestAt, (try? await API.sawAnnouncements(through: latest)) != nil {
                session.newsCount = 0
            }
        } catch {
            guard let message = error.shown else { return }
            if news.value == nil { news = .failed(message) } else { self.error = message }
        }
    }

    private func loadMore() async {
        guard let number = nextPage, let shown = news.value else { return }
        do {
            let page = try await API.announcements(page: number, signedIn: session.isSignedIn)
            error = nil
            newIDs.formUnion(page.items.filter(\.isNew).map(\.id))
            // One posted meanwhile pushes the last one of a page onto the next.
            let known = Set(shown.map(\.id))
            news = .loaded(shown + page.items.filter { !known.contains($0.id) })
            nextPage = page.hasNext ? number + 1 : nil
        } catch {
            self.error = error.shown
        }
    }
}

private struct AnnouncementCard: View {
    let item: Announcement
    let isNew: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Text("HealAll team").font(.subheadline.weight(.semibold))
                Text(Format.relative(item.createdAt) + (item.editedAt == nil ? "" : " · Edited"))
                    .font(.footnote)
                    .foregroundStyle(Theme.muted)
                Spacer(minLength: 0)
                if isNew {
                    Text("New")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 4)
                        .background(Theme.primaryFill, in: .capsule)
                }
                if item.pinned {
                    Image(systemName: "pin.fill").font(.footnote).foregroundStyle(Theme.muted).accessibilityLabel("Pinned")
                }
            }
            Text(item.title).font(.title3.weight(.semibold)).accessibilityAddTraits(.isHeader)
            Text(Format.linked(item.body)).foregroundStyle(Theme.muted).tint(Theme.primary).textSelection(.enabled)
        }
        .card()
    }
}
