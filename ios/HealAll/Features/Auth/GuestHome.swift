import SwiftUI

/// What people see before they sign in: real requests, readable by anyone, and
/// the way in. Browsing needs no account (guideline 5.1.1(v)).
struct GuestHome: View {
    @Environment(SessionStore.self) private var session
    @State private var posts: Loadable<[PostSummary]> = .loading
    @State private var category: String?
    @State private var sheet: AuthSheet?

    enum AuthSheet: String, Identifiable {
        case signIn, join
        var id: String { rawValue }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(spacing: 14) {
                    if let farewell = session.farewell { Notice(text: farewell) }
                    welcome
                    CategoryChips(selection: $category)
                    content
                }
                .padding(.horizontal)
                .padding(.bottom, 16)
            }
            .background(Theme.background)
            .navigationTitle("HealAll")
            .navigationDestination(for: PostSummary.ID.self) { GuestPostView(id: $0) { sheet = .signIn } }
            .navigationDestination(for: Route.self) { $0.screen }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { AnnouncementsButton() }
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink { AboutView() } label: { Label("About", systemImage: "info.circle") }
                }
            }
            .refreshable { await load() }
            .task(id: category) { await load() }
            .task {
                // Shows the button once the server has announcements for visitors.
                if (try? await API.announcements(signedIn: false)) != nil, !session.isSignedIn { session.newsCount = 0 }
            }
            .safeAreaInset(edge: .bottom) { actions }
        }
        .sheet(item: $sheet) { sheet in
            switch sheet {
            case .signIn: SignInView { self.sheet = .join }
            case .join: JoinView { self.sheet = .signIn }
            }
        }
    }

    private var welcome: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("People near you, ready to help")
                .font(.system(.title2, design: .serif, weight: .semibold))
            Text("Ask for help, or give some. Every request is checked by members before it shows here.")
                .font(.subheadline)
                .foregroundStyle(Theme.muted)
        }
        .card()
    }

    @ViewBuilder private var content: some View {
        switch posts {
        case .loading: ProgressView().padding(40)
        case .failed(let message): LoadFailure(message: message, retry: load)
        case .loaded(let posts) where posts.isEmpty:
            ContentUnavailableView(
                "No open requests", systemImage: "heart", description: Text("Nobody needs this kind of help right now."))
        case .loaded(let posts):
            ForEach(posts) { post in
                NavigationLink(value: post.id) { PostCard(post: post) }.buttonStyle(.plain)
            }
        }
    }

    private var actions: some View {
        HStack(spacing: 12) {
            Button("Join") { sheet = .join }.buttonStyle(GuestButtonStyle())
            Button("Sign in") { sheet = .signIn }.buttonStyle(.healPrimary)
        }
        .padding(.horizontal)
        .padding(.vertical, 10)
        .background(.bar)
    }

    private func load() async {
        do {
            posts = .loaded(try await API.publicFeed(page: 1, category: category).items)
        } catch {
            if let message = error.shown { posts = .failed(message) }
        }
    }
}

private struct GuestButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .foregroundStyle(Theme.primary)
            .frame(maxWidth: .infinity, minHeight: 50)
            .background(Theme.primarySoft, in: .capsule)
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

/// A request as a visitor sees it: no address, and signing in to act on it.
struct GuestPostView: View {
    let id: UUID
    let signIn: () -> Void
    @State private var post: Loadable<PostSummary> = .loading
    @State private var comments: [Comment] = []

    var body: some View {
        ScrollView {
            switch post {
            case .loading: ProgressView().padding(60)
            case .failed(let message): LoadFailure(message: message, retry: load)
            case .loaded(let post):
                VStack(spacing: 14) {
                    PostHeader(
                        title: post.title, text: post.description, category: post.category, urgency: post.urgency,
                        place: post.place, author: post.author, date: post.createdAt)
                    if !comments.isEmpty {
                        VStack(alignment: .leading, spacing: 14) {
                            Text("Comments").font(.headline)
                            ForEach(comments) { CommentRow(comment: $0) }
                        }
                        .card()
                    }
                }
                .padding()
            }
        }
        .background(Theme.background)
        .navigationTitle("Request")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ShareLink(item: AppConfig.postURL(id)) }
        .safeAreaInset(edge: .bottom) {
            Button("Sign in to help", action: signIn).buttonStyle(.healPrimary).padding().background(.bar)
        }
        .task { await load() }
    }

    private func load() async {
        do {
            post = .loaded(try await API.publicPost(id))
            comments = (try? await API.publicComments(id)) ?? []
        } catch {
            if let message = error.shown { post = .failed(message) }
        }
    }
}
