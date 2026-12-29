import SwiftUI

/// Requests to talk, then private conversations.
struct InboxView: View {
    @Environment(SessionStore.self) private var session
    @Environment(Router.self) private var router
    @State private var conversations: Loadable<[Conversation]> = .loading
    @State private var requests: [IncomingRequest] = []
    @State private var error: String?
    @State private var blocking: MemberRef?
    @State private var reporting: ReportTarget?

    var body: some View {
        List {
            if error != nil { ErrorNotice(text: error).listRowSeparator(.hidden) }
            if !requests.isEmpty {
                Section("Requests") { ForEach(requests) { requestRow($0) } }
            }
            switch conversations {
            case .loading: ProgressView().frame(maxWidth: .infinity).listRowSeparator(.hidden)
            case .failed(let message): LoadFailure(message: message, retry: load).listRowSeparator(.hidden)
            case .loaded(let all) where all.isEmpty && requests.isEmpty: empty.listRowSeparator(.hidden)
            case .loaded(let all):
                if !all.isEmpty { Section(requests.isEmpty ? "" : "Conversations") { ForEach(all) { row($0) } } }
            }
        }
        .listStyle(.plain)
        .navigationTitle("Messages")
        .refreshable { await load() }
        .task { await load() }
        .blocking($blocking) { Task { await load() } }
        .reporting($reporting)
    }

    private var empty: some View {
        ContentUnavailableView {
            Label("No conversations yet", systemImage: "message")
        } description: {
            Text("Chats are private and open only when both of you agree. Offer to help someone to start one.")
        } actions: {
            Button("Browse requests") { router.tab = .feed }.buttonStyle(.healSecondary)
        }
    }

    private func subject(of request: IncomingRequest) -> String {
        guard let title = request.postTitle else { return "Wants to talk with you" }
        let wants = request.sentByAuthor == true ? "Wants to talk about" : "Wants to help with"
        return "\(wants) \u{201C}\(title)\u{201D}"
    }

    private func requestRow(_ request: IncomingRequest) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                Avatar(name: request.fromMember.name, url: request.fromMember.avatarUrl, size: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text(request.fromMember.name).font(.headline)
                    Text(subject(of: request))
                        .font(.subheadline)
                        .foregroundStyle(Theme.muted)
                }
            }
            HStack {
                AsyncButton { await accept(request) } label: { Text("Accept") }.buttonStyle(.healPrimary)
                AsyncButton { await decline(request) } label: { Text("Decline") }.buttonStyle(.healSecondary)
            }
        }
        .padding(.vertical, 6)
        .contextMenu {
            Button("View profile", systemImage: "person") { router.push(.member(request.fromMember.id)) }
            Button("Report", systemImage: "flag") {
                reporting = ReportTarget(kind: .user, id: request.fromMember.id, member: request.fromMember)
            }
            Button("Block", systemImage: "hand.raised", role: .destructive) { blocking = request.fromMember }
        }
    }

    @ViewBuilder private func row(_ conversation: Conversation) -> some View {
        let name = conversation.otherMember?.name ?? "Former member"
        let isBlocked = conversation.blocked == true
        NavigationLink(value: Route.conversation(conversation.id)) {
            HStack(spacing: 12) {
                Avatar(name: name, url: conversation.otherMember?.avatarUrl, size: 48)
                VStack(alignment: .leading, spacing: 3) {
                    HStack {
                        Text(name).font(.headline).lineLimit(1)
                        Spacer()
                        Text(Format.relative(conversation.lastMessage?.createdAt ?? conversation.createdAt))
                            .font(.caption)
                            .foregroundStyle(Theme.muted)
                    }
                    Text(preview(conversation)).font(.subheadline).foregroundStyle(Theme.muted).lineLimit(2)
                }
            }
            .padding(.vertical, 4)
        }
        .disabled(isBlocked)
        .swipeActions(allowsFullSwipe: false) {
            if let member = conversation.otherMember, !isBlocked {
                Button("Block", systemImage: "hand.raised") { blocking = member }.tint(Theme.danger)
                Button("Report", systemImage: "flag") {
                    reporting = ReportTarget(kind: .user, id: member.id, member: member)
                }
                .tint(Theme.warning)
            }
        }
    }

    private func preview(_ conversation: Conversation) -> String {
        if conversation.blocked == true { return "This conversation isn't available." }
        guard let last = conversation.lastMessage else { return "Say hello" }
        return last.senderId == session.user?.id ? "You: \(last.body)" : last.body
    }

    private func load() async {
        do {
            async let waiting = API.messageRequests()
            conversations = .loaded(try await API.conversations())
            requests = (try? await waiting) ?? requests
            session.requestCount = requests.count
        } catch {
            if let message = error.shown, conversations.value == nil { conversations = .failed(message) }
        }
    }

    private func accept(_ request: IncomingRequest) async {
        error = nil
        do {
            let conversation = try await API.accept(request.id)
            drop(request)
            router.push(.conversation(conversation.id))
        } catch {
            self.error = error.shown
        }
    }

    private func decline(_ request: IncomingRequest) async {
        error = nil
        do {
            try await API.decline(request.id)
            drop(request)
        } catch {
            self.error = error.shown
        }
    }

    private func drop(_ request: IncomingRequest) {
        withAnimation { requests.removeAll { $0.id == request.id } }
        session.requestCount = requests.count
    }
}
