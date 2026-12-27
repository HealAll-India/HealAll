import SwiftUI

/// A private conversation. New messages are fetched every few seconds while
/// it is open; the API has no live connection to listen on.
struct ChatView: View {
    let id: UUID

    @Environment(SessionStore.self) private var session
    @Environment(Router.self) private var router
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @State private var member: MemberRef?
    @State private var messages: Loadable<[ChatMessage]> = .loading
    @State private var olderPage = 2
    @State private var hasOlder = false
    @State private var draft = ""
    @State private var error: String?
    @State private var reporting: ReportTarget?
    @State private var blocking: MemberRef?

    private var all: [ChatMessage] { messages.value ?? [] }

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 4) {
                if hasOlder { AsyncButton("Show earlier messages") { await loadOlder() }.font(.footnote).padding() }
                switch messages {
                case .loading: ProgressView().padding(60)
                case .failed(let message): LoadFailure(message: message) { await load() }
                case .loaded(let all) where all.isEmpty:
                    Text("Say hello. Only the two of you can read this chat.")
                        .font(.subheadline)
                        .foregroundStyle(Theme.muted)
                        .padding(40)
                case .loaded(let all):
                    ForEach(Array(all.enumerated()), id: \.element.id) { index, message in
                        if index == 0 || !Calendar.current.isDate(
                            message.createdAt, inSameDayAs: all[index - 1].createdAt) {
                            Text(Format.day(message.createdAt))
                                .font(.caption.weight(.medium))
                                .foregroundStyle(Theme.muted)
                                .padding(.vertical, 10)
                        }
                        bubble(message)
                    }
                }
            }
            .padding(.horizontal)
            .padding(.vertical, 8)
        }
        .defaultScrollAnchor(.bottom)
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.background)
        .safeAreaInset(edge: .bottom) { composer }
        .navigationTitle(member?.name ?? "Chat")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .toolbar { if let member { menu(member) } }
        .task(id: scenePhase) {
            guard scenePhase == .active else { return }
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: .seconds(5))
            }
        }
        .reporting($reporting)
        .blocking($blocking) { dismiss() }
        .sensoryFeedback(.impact(weight: .light), trigger: all.last?.id) { old, _ in old != nil }
    }

    private func bubble(_ message: ChatMessage) -> some View {
        let mine = message.senderId == session.user?.id
        return HStack {
            if mine { Spacer(minLength: 60) }
            VStack(alignment: mine ? .trailing : .leading, spacing: 2) {
                Text(message.body)
                    .foregroundStyle(mine ? Color.white : Color.primary)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 9)
                    .background(mine ? Theme.primaryFill : Theme.surface, in: .rect(cornerRadius: 18))
                    .contextMenu {
                        Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = message.body }
                        if !mine, let member {
                            Button("Report", systemImage: "flag") {
                                reporting = ReportTarget(kind: .message, id: message.id, member: member)
                            }
                        }
                    }
                Text(message.createdAt, style: .time).font(.caption2).foregroundStyle(Theme.muted)
            }
            if !mine { Spacer(minLength: 60) }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(mine ? "You" : member?.name.firstWord ?? "Member"): \(message.body)")
    }

    private var composer: some View {
        VStack(spacing: 8) {
            ErrorNotice(text: error)
            HStack(alignment: .bottom, spacing: 8) {
                TextField("Message", text: $draft, axis: .vertical)
                    .lineLimit(1...5)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(Theme.sunken, in: .rect(cornerRadius: 20))
                    .accessibilityIdentifier("message")
                AsyncButton { await send() } label: {
                    Image(systemName: "arrow.up.circle.fill").font(.system(size: 34))
                }
                .disabled(draft.trimmed.isEmpty)
                .accessibilityLabel("Send")
            }
        }
        .padding(.horizontal)
        .padding(.vertical, 8)
        .background(.bar)
    }

    @ToolbarContentBuilder private func menu(_ member: MemberRef) -> some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            Menu("More", systemImage: "ellipsis.circle") {
                Button("View profile", systemImage: "person") { router.push(.member(member.id)) }
                Button("Report \(member.name.firstWord)", systemImage: "flag") {
                    reporting = ReportTarget(kind: .user, id: member.id, member: member)
                }
                Button("Block \(member.name.firstWord)", systemImage: "hand.raised", role: .destructive) {
                    blocking = member
                }
            }
        }
    }

    // MARK: Work

    private func load() async {
        do {
            let page = try await API.conversation(id)
            member = page.conversation.otherMember
            if messages.value == nil { hasOlder = page.hasMore ?? false }
            merge(page.messages)
        } catch {
            // A failed background check keeps what is already on screen.
            if let message = error.shown, messages.value == nil { messages = .failed(message) }
        }
    }

    private func loadOlder() async {
        do {
            let page = try await API.conversation(id, page: olderPage)
            olderPage += 1
            hasOlder = page.hasMore ?? false
            merge(page.messages)
        } catch {
            self.error = error.shown
        }
    }

    private func merge(_ new: [ChatMessage]) {
        let known = Set(all.map(\.id))
        let added = new.filter { !known.contains($0.id) }
        if added.isEmpty, messages.value != nil { return }
        messages = .loaded((all + added).sorted { $0.createdAt < $1.createdAt })
    }

    private func send() async {
        let text = draft.trimmed
        guard !text.isEmpty else { return }
        error = nil
        do {
            merge([try await API.send(text, to: id)])
            draft = ""
        } catch {
            self.error = error.shown
        }
    }
}
