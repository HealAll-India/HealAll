import MapKit
import SwiftUI

/// One request: what's needed, where, the comments, and "I can help".
struct PostView: View {
    let id: UUID

    @Environment(SessionStore.self) private var session
    @Environment(Router.self) private var router
    @Environment(\.dismiss) private var dismiss
    @State private var post: Loadable<PostDetail> = .loading
    @State private var comments: [Comment] = []
    @State private var commentsError: String?
    @State private var draft = ""
    @State private var offered = false
    @State private var error: String?
    @State private var editing: PostDetail?
    @State private var confirmingDelete = false
    @State private var reporting: ReportTarget?
    @State private var blocking: MemberRef?
    @FocusState private var commenting: Bool

    var body: some View {
        ScrollView {
            switch post {
            case .loading: ProgressView().padding(60)
            case .failed(let message): LoadFailure(message: message, retry: load)
            case .loaded(let post): details(post)
            }
        }
        .background(Theme.background)
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle("Request")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { if let post = post.value { menu(post) } }
        .safeAreaInset(edge: .bottom) { if let post = post.value, post.isOpen { bottomBar(post) } }
        .refreshable { await load() }
        .task { await load() }
        .sheet(item: $editing) { post in EditPostView(post: post) { self.post = .loaded($0) } }
        .reporting($reporting)
        .blocking($blocking) { if isAuthorBlocked { dismiss() } }
        .confirmationDialog("Delete this request?", isPresented: $confirmingDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive) { Task { await delete() } }
        } message: {
            Text("This can't be undone.")
        }
        .sensoryFeedback(.success, trigger: offered) { _, now in now }
    }

    private var isAuthorBlocked: Bool { post.value.map { session.blocked.contains($0.author.id) } ?? false }

    private func isMine(_ post: PostDetail) -> Bool { post.author.id == session.user?.id }

    private func details(_ post: PostDetail) -> some View {
        VStack(spacing: 14) {
            if post.status != "active" {
                let status = StatusMeta.post(post.status)
                let forChild = post.status == "submitted" && post.onBehalfOf == "child"
                Notice(title: status.label, text: forChild ? "The HealAll team checks requests for a child." : status.detail, icon: status.icon, tint: status.tint)
            }
            if isMine(post) && post.isEditable { draftActions(post) }
            ErrorNotice(text: error)
            PostHeader(
                title: post.title, text: post.description, category: post.category, urgency: post.urgency,
                place: post.place, forSomeoneElse: post.forSomeoneElse == true,
                who: post.onBehalfOf.map { OnBehalfMeta.of($0).label }, author: post.author, date: post.createdAt)
            PostLocation(post: post)
            if post.isOpen { thread(post) }
        }
        .padding()
    }

    private func draftActions(_ post: PostDetail) -> some View {
        HStack {
            Button("Edit") { editing = post }.buttonStyle(.healSecondary)
            AsyncButton { await submit() } label: { Text("Send for approval") }.buttonStyle(.healPrimary)
        }
    }

    // MARK: Comments

    private func thread(_ post: PostDetail) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Comments").font(.headline)
            if let commentsError {
                ErrorNotice(text: commentsError)
            } else if visibleComments.isEmpty {
                Text("No comments yet. Ask a question or share a lead.").font(.subheadline).foregroundStyle(Theme.muted)
            }
            ForEach(visibleComments) { comment in
                CommentRow(comment: comment).contextMenu { commentMenu(comment) }
            }
        }
        .card()
    }

    private var visibleComments: [Comment] { comments.filter { !session.blocked.contains($0.author.id) } }

    @ViewBuilder private func commentMenu(_ comment: Comment) -> some View {
        Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = comment.body }
        if comment.author.id == session.user?.id {
            Button("Delete", systemImage: "trash", role: .destructive) { Task { await remove(comment) } }
        } else {
            let author = MemberRef(id: comment.author.id, name: comment.author.name, avatarUrl: nil)
            Button("View profile", systemImage: "person") { router.push(.member(author.id)) }
            Button("Report", systemImage: "flag") {
                reporting = ReportTarget(kind: .comment, id: comment.id, member: author)
            }
            Button("Block \(author.name.firstWord)", systemImage: "hand.raised", role: .destructive) {
                blocking = author
            }
        }
    }

    // MARK: Bars and menus

    private func bottomBar(_ post: PostDetail) -> some View {
        VStack(spacing: 10) {
            HStack(alignment: .bottom, spacing: 8) {
                TextField("Write a public comment", text: $draft, axis: .vertical)
                    .lineLimit(1...4)
                    .focused($commenting)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(Theme.sunken, in: .rect(cornerRadius: 20))
                    .accessibilityIdentifier("comment")
                // Always there, so the field never resizes while someone types.
                AsyncButton { await comment() } label: {
                    Image(systemName: "arrow.up.circle.fill").font(.system(size: 34))
                }
                .disabled(draft.trimmed.isEmpty)
                .accessibilityLabel("Post comment")
            }
            if !isMine(post) && !commenting && post.status == "active" {
                AsyncButton { await offer(post) } label: {
                    Label(offered ? "Offer sent" : "I can help", systemImage: offered ? "checkmark" : "hand.raised.fill")
                }
                .buttonStyle(.healPrimary)
                .disabled(offered)
                .accessibilityIdentifier("help")
                if offered {
                    Text("You can chat as soon as \(post.author.name.firstWord) accepts.")
                        .font(.footnote)
                        .foregroundStyle(Theme.muted)
                }
            }
        }
        .padding(.horizontal)
        .padding(.vertical, 10)
        .background(.bar)
    }

    @ToolbarContentBuilder private func menu(_ post: PostDetail) -> some ToolbarContent {
        ToolbarItemGroup(placement: .topBarTrailing) {
            if post.isOpen { ShareLink(item: AppConfig.postURL(post.id)) }
            Menu("More", systemImage: "ellipsis.circle") {
                if isMine(post) {
                    if post.isOpen {
                        Button("Track and close it", systemImage: "checkmark.seal") { router.push(.cases) }
                    }
                    if post.society != nil {
                        Button("Remove society", systemImage: "building.2") { Task { await removeSociety() } }
                    }
                    Button("Delete", systemImage: "trash", role: .destructive) { confirmingDelete = true }
                } else {
                    let author = MemberRef(id: post.author.id, name: post.author.name, avatarUrl: nil)
                    Button("View \(author.name.firstWord)'s profile", systemImage: "person") {
                        router.push(.member(author.id))
                    }
                    if post.isOpen {
                        Button("Report", systemImage: "flag") {
                            reporting = ReportTarget(kind: .post, id: post.id, member: author)
                        }
                    }
                    Button("Block \(author.name.firstWord)", systemImage: "hand.raised", role: .destructive) {
                        blocking = author
                    }
                }
            }
        }
    }

    // MARK: Work

    private func load() async {
        do {
            let loaded = try await API.post(id)
            post = .loaded(loaded)
            guard loaded.isOpen else { return }
            do {
                comments = try await API.comments(id)
                commentsError = nil
            } catch {
                commentsError = error.shown
            }
        } catch {
            if let message = error.shown, post.value == nil { post = .failed(message) }
        }
    }

    private func attempt(_ work: () async throws -> Void) async {
        error = nil
        do { try await work() } catch { self.error = error.shown }
    }

    private func comment() async {
        await attempt {
            comments.append(try await API.addComment(id, draft.trimmed))
            draft = ""
            commenting = false
        }
    }

    private func remove(_ comment: Comment) async {
        await attempt {
            try await API.deleteComment(comment.id)
            comments.removeAll { $0.id == comment.id }
        }
    }

    private func offer(_ post: PostDetail) async {
        await attempt {
            do {
                try await API.askToMessage(post.author.id, about: post.id)
            } catch let error as APIError where error.status == 409 {
                // An offer is already waiting for an answer.
            }
            offered = true
        }
    }

    private func submit() async { await attempt { post = .loaded(try await API.submitPost(id)) } }

    private func removeSociety() async { await attempt { post = .loaded(try await API.removeSociety(id)) } }

    private func delete() async {
        await attempt {
            try await API.deletePost(id)
            dismiss()
        }
    }
}

struct CommentRow: View {
    let comment: Comment

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Avatar(name: comment.author.name, size: 32)
            VStack(alignment: .leading, spacing: 3) {
                HStack {
                    Text(comment.author.name).font(.subheadline.weight(.semibold))
                    Text(Format.relative(comment.createdAt)).font(.caption).foregroundStyle(Theme.muted)
                }
                Text(comment.body).font(.subheadline)
            }
            Spacer(minLength: 0)
        }
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }
}

/// The place, on Apple Maps. Everyone but the author and the case team gets
/// the area only: the server never sends them the address.
private struct PostLocation: View {
    let post: PostDetail

    private var coordinate: CLLocationCoordinate2D? {
        guard let latitude = post.latitude, let longitude = post.longitude else { return nil }
        return CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
    }

    var body: some View {
        if post.address != nil || coordinate != nil {
            VStack(alignment: .leading, spacing: 10) {
                Text("Location").font(.headline)
                if let address = post.address { Text(address).font(.subheadline) }
                Text([post.city, post.pincode].compactMap { $0 }.joined(separator: ", "))
                    .font(.subheadline)
                    .foregroundStyle(Theme.muted)
                if !post.showsExactLocation {
                    Text("Approximate area. The exact address goes only to the people on the case.")
                        .font(.footnote)
                        .foregroundStyle(Theme.muted)
                }
                if let coordinate { map(coordinate) }
            }
            .card()
        }
    }

    @ViewBuilder private func map(_ coordinate: CLLocationCoordinate2D) -> some View {
        let exact = post.showsExactLocation
        Map(initialPosition: .region(MKCoordinateRegion(
            center: coordinate, latitudinalMeters: exact ? 800 : 4000, longitudinalMeters: exact ? 800 : 4000))
        ) {
            if exact {
                Marker(post.title, coordinate: coordinate).tint(Theme.primaryFill)
            } else {
                MapCircle(center: coordinate, radius: 1000)
                    .foregroundStyle(Theme.primaryFill.opacity(0.2))
                    .stroke(Theme.primaryFill, lineWidth: 2)
            }
        }
        .frame(height: 200)
        .clipShape(.rect(cornerRadius: 14))
        if exact {
            Button("Directions", systemImage: "arrow.triangle.turn.up.right.diamond") {
                let item = MKMapItem(placemark: MKPlacemark(coordinate: coordinate))
                item.name = post.title
                item.openInMaps(launchOptions: [MKLaunchOptionsDirectionsModeKey: MKLaunchOptionsDirectionsModeDefault])
            }
            .buttonStyle(.healSecondary)
        }
    }
}
