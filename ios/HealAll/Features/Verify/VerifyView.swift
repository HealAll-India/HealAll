import SwiftUI

/// New requests waiting for members to check them before they go live.
struct VerifyView: View {
    @Environment(SessionStore.self) private var session
    @State private var queue: Loadable<VoteQueue> = .loading
    @State private var voted: Set<UUID> = []
    @State private var message: String?
    @State private var error: String?
    @State private var asking: (item: VoteItem, decision: String)?
    @State private var reason = ""

    private var items: [VoteItem] {
        (queue.value?.items ?? []).filter { !voted.contains($0.id) && !session.blocked.contains($0.author.id) }
    }

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 14) {
                Text("A request goes live once \(queue.value?.threshold ?? 3) verified members approve it. Check that it's real, clear and safe.")
                    .font(.subheadline)
                    .foregroundStyle(Theme.muted)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if let message { Notice(text: message, icon: "checkmark.circle.fill", tint: Theme.primary) }
                ErrorNotice(text: error)
                content
            }
            .padding(.horizontal)
            .padding(.bottom)
        }
        .background(Theme.background)
        .navigationTitle("Verify")
        .refreshable { await load() }
        .task { await load() }
        .sensoryFeedback(.success, trigger: voted.count) { $1 > $0 }
        .alert(asking?.decision == "reject" ? "Why reject it?" : "What's missing?", isPresented: Binding {
            asking != nil
        } set: { if !$0 { asking = nil } }) {
            TextField("Reason", text: $reason)
            Button("Send") { [asking, reason] in
                if let asking { Task { await vote(asking.item, asking.decision, reason: reason.trimmed.nilIfEmpty) } }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("A short reason helps the person fix it.")
        }
    }

    @ViewBuilder private var content: some View {
        switch queue {
        case _ where session.user?.isVerified != true:
            ContentUnavailableView(
                "Confirm your email first", systemImage: "checkmark.shield",
                description: Text("Only verified members can vote on requests."))
        case .loading: ProgressView().padding(60)
        case .failed(let message): LoadFailure(message: message, retry: load)
        case .loaded where items.isEmpty:
            ContentUnavailableView(
                "Nothing to review", systemImage: "checkmark.circle",
                description: Text("New requests show here as members send them. You can't vote on your own."))
        case .loaded: ForEach(items) { row($0) }
        }
    }

    private func row(_ item: VoteItem) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 6) {
                UrgencyBadge(urgency: item.urgency)
                CategoryBadge(category: item.category)
                Spacer()
                Text(Format.relative(item.submittedAt)).font(.caption).foregroundStyle(Theme.muted)
            }
            Text(item.title).font(.headline)
            Text(item.description).font(.subheadline)
            Label(Format.place(society: item.society, city: item.city), systemImage: "mappin.and.ellipse")
                .font(.footnote)
                .foregroundStyle(Theme.muted)
            if item.forSomeoneElse == true { ForSomeoneElse() }
            HStack {
                NavigationLink(value: Route.member(item.author.id)) {
                    HStack {
                        Avatar(name: item.author.name, size: 26)
                        Text(item.author.name).font(.footnote.weight(.medium))
                    }
                }
                .buttonStyle(.plain)
                Spacer()
                Text("\(item.votes.approve) of \(item.votes.threshold) approvals")
                    .font(.footnote)
                    .foregroundStyle(Theme.muted)
            }
            AsyncButton { await vote(item, "approve", reason: nil) } label: { Label("Approve", systemImage: "checkmark") }
                .buttonStyle(.healPrimary)
            HStack {
                Button("Ask for details") { ask(item, "needs_info") }.buttonStyle(.healSecondary)
                Spacer()
                Button("Reject", role: .destructive) { ask(item, "reject") }.foregroundStyle(Theme.danger)
            }
        }
        .card()
    }

    private func ask(_ item: VoteItem, _ decision: String) {
        reason = ""
        asking = (item, decision)
    }

    private func load() async {
        guard session.user?.isVerified == true else { return }
        do {
            queue = .loaded(try await API.voteQueue())
            voted = []
        } catch {
            if let message = error.shown, queue.value == nil { queue = .failed(message) }
        }
    }

    private func vote(_ item: VoteItem, _ decision: String, reason: String?) async {
        error = nil
        message = nil
        do {
            let result = try await API.vote(item.id, decision, reason: reason)
            withAnimation { _ = voted.insert(item.id) }
            session.voted()
            message = result.promotedToActive
                ? "\u{201C}\(item.title)\u{201D} is now live. Thank you for checking it."
                : "Thank you, your vote is in."
        } catch {
            self.error = error.shown
        }
    }
}
