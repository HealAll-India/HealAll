import SwiftUI

/// Open requests, most urgent first: search, filters, endless scrolling.
struct FeedView: View {
    @Environment(SessionStore.self) private var session
    @Environment(Router.self) private var router
    @State private var model = FeedModel()
    @State private var city: String?
    @State private var society: String?
    @State private var societies: [SocietyList.Item] = []
    @State private var category: String?
    @State private var urgency: String?
    @State private var search = ""
    @State private var reporting: ReportTarget?
    @State private var blocking: MemberRef?

    private var filter: FeedModel.Filter {
        .init(city: city, society: society, category: category, urgency: urgency, search: search.trimmed)
    }

    private var posts: [PostSummary] { model.posts.filter { !session.blocked.contains($0.author.id) } }

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 14) {
                CategoryChips(selection: $category)
                if session.voteCount > 0 { waiting }
                if model.isLoading && posts.isEmpty {
                    ProgressView().padding(60)
                } else if let error = model.error, posts.isEmpty {
                    LoadFailure(message: error) { await model.reload(filter) }
                } else if posts.isEmpty {
                    empty
                } else {
                    ForEach(posts) { row($0) }
                    if model.isLoading { ProgressView().padding() }
                }
            }
            .padding(.horizontal)
            .padding(.bottom, 90)
        }
        .background(Theme.background)
        .navigationTitle("Requests")
        .searchable(text: $search, prompt: "Search requests")
        .toolbar {
            ToolbarItem(placement: .topBarLeading) { AnnouncementsButton() }
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    placeFilters
                    Picker("Urgency", selection: $urgency) {
                        Text("Any urgency").tag(String?.none)
                        ForEach(UrgencyMeta.all.reversed()) { Text($0.label).tag(Optional($0.value)) }
                    }
                } label: {
                    Label("Filter", systemImage: urgency == nil && city == nil
                        ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill")
                }
            }
        }
        .overlay(alignment: .bottomTrailing) { askButton }
        .refreshable {
            await model.reload(filter)
            await session.refresh()
        }
        .task(id: filter) {
            // Wait for a pause in typing before searching.
            if filter.search != model.filter?.search ?? "" {
                do { try await Task.sleep(for: .milliseconds(350)) } catch { return }
            }
            if filter != model.filter { await model.reload(filter) }
        }
        .task(id: city) {
            societies = []
            guard let city else { return }
            societies = (try? await API.societies(in: city)) ?? []
        }
        .onChange(of: city) { society = nil }
        .reporting($reporting)
        .blocking($blocking)
    }

    private func row(_ post: PostSummary) -> some View {
        NavigationLink(value: Route.post(post.id)) { PostCard(post: post) }
            .buttonStyle(.plain)
            .contextMenu {
                ShareLink(item: AppConfig.postURL(post.id))
                if post.author.id != session.user?.id {
                    let author = MemberRef(id: post.author.id, name: post.author.name, avatarUrl: nil)
                    Button("Report", systemImage: "flag") {
                        reporting = ReportTarget(kind: .post, id: post.id, member: author)
                    }
                    Button("Block \(author.name.firstWord)", systemImage: "hand.raised", role: .destructive) {
                        blocking = author
                    }
                }
            }
            .onAppear {
                if post.id == posts.last?.id { Task { await model.loadMore() } }
            }
    }

    /// City, then the societies people named on open requests there.
    @ViewBuilder private var placeFilters: some View {
        Picker("City", selection: $city) {
            Text("All cities").tag(String?.none)
            ForEach(model.cities.sorted(), id: \.self) { Text($0).tag(Optional($0)) }
        }
        .pickerStyle(.menu)
        if !societies.isEmpty {
            Picker("Society", selection: $society) {
                Text("All societies").tag(String?.none)
                ForEach(societies, id: \.self) { Text("\($0.name) (\($0.count))").tag(Optional($0.name)) }
            }
            .pickerStyle(.menu)
        }
    }

    private var waiting: some View {
        Button { router.tab = .verify } label: {
            HStack {
                Image(systemName: "checkmark.circle.badge.questionmark").foregroundStyle(Theme.primary)
                Text("\(Format.plural(session.voteCount, "request")) \(session.voteCount == 1 ? "needs" : "need") your vote")
                    .font(.subheadline.weight(.medium))
                Spacer()
                Image(systemName: "chevron.right").font(.caption).foregroundStyle(Theme.muted)
            }
            .padding(14)
            .background(Theme.primarySoft, in: .rect(cornerRadius: 14))
        }
        .buttonStyle(.plain)
    }

    private var empty: some View {
        ContentUnavailableView {
            Label("No requests here", systemImage: "heart")
        } description: {
            Text(filter == .init() ? "Nobody is waiting for help right now." : "Try another word or fewer filters.")
        } actions: {
            if filter != .init() {
                Button("Clear filters") {
                    city = nil
                    category = nil
                    urgency = nil
                    search = ""
                }
                .buttonStyle(.healSecondary)
            }
        }
    }

    private var askButton: some View {
        Button { router.asking = true } label: {
            Label("Ask for help", systemImage: "plus")
                .font(.headline)
                .foregroundStyle(.white)
                .padding(.horizontal, 20)
                .frame(minHeight: 52)
                .background(Theme.primaryFill, in: .capsule)
                .shadow(color: .black.opacity(0.2), radius: 8, y: 4)
        }
        .padding()
        .accessibilityIdentifier("ask")
    }
}

@MainActor @Observable
final class FeedModel {
    struct Filter: Equatable {
        var city: String?
        var society: String?
        var category: String?
        var urgency: String?
        var search = ""
    }

    private(set) var posts: [PostSummary] = []
    /// Every city seen so far, so choosing one doesn't hide the others.
    private(set) var cities: Set<String> = []
    private(set) var isLoading = false
    private(set) var error: String?
    private(set) var filter: Filter?
    private var page = 1
    private var hasMore = false

    func reload(_ filter: Filter) async {
        if filter != self.filter { posts = [] }
        self.filter = filter
        isLoading = true
        error = nil
        await load(page: 1, filter)
    }

    func loadMore() async {
        guard hasMore, !isLoading, let filter else { return }
        isLoading = true
        await load(page: page + 1, filter)
    }

    private func load(page: Int, _ filter: Filter) async {
        do {
            let result = try await API.feed(
                page: page, city: filter.city, society: filter.society, category: filter.category,
                urgency: filter.urgency, search: filter.search)
            guard filter == self.filter else { return }
            // A post can move between pages while someone scrolls.
            let known = Set(page == 1 ? [] : posts.map(\.id))
            posts = (page == 1 ? [] : posts) + result.items.filter { !known.contains($0.id) }
            cities.formUnion(result.items.map(\.city))
            self.page = page
            hasMore = result.hasNext
        } catch {
            guard filter == self.filter else { return }
            self.error = error.shown
            if error is CancellationError { self.filter = nil }
        }
        isLoading = false
    }
}
