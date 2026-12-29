import SwiftUI

/// Something a member can report to the moderators.
struct ReportTarget: Identifiable {
    enum Kind: String { case post, comment, message, user }

    let kind: Kind
    let id: UUID
    /// Whoever wrote it, so they can be blocked in the same step.
    let member: MemberRef

    var title: String { kind == .user ? "Report \(member.name.firstWord)" : "Report this \(kind.rawValue)" }
}

struct ReportView: View {
    let target: ReportTarget

    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var reason = ""
    @State private var details = ""
    @State private var alsoBlock = false
    @State private var error: String?
    @State private var sent = false

    private static let reasons = [
        ("harassment", "Harassment or bullying"),
        ("fraud", "Scam or fraud"),
        ("solicitation", "Asking for money or selling something"),
        ("spam", "Spam"),
        ("crisis", "Someone may be in danger"),
        ("other", "Something else"),
    ]

    var body: some View {
        NavigationStack {
            if sent {
                ContentUnavailableView {
                    Label("Report sent", systemImage: "checkmark.shield.fill")
                } description: {
                    Text("Thank you. A moderator will look at it. \(target.member.name.firstWord) won't be told who reported it.")
                } actions: {
                    Button("Done") { dismiss() }.buttonStyle(.healSecondary)
                }
            } else {
                form
            }
        }
    }

    private var form: some View {
        Form {
            Section("What's wrong?") {
                Picker("Reason", selection: $reason) {
                    ForEach(Self.reasons, id: \.0) { Text($0.1).tag($0.0) }
                }
                .pickerStyle(.inline)
                .labelsHidden()
            }
            if reason == "crisis" { Section { CrisisNote() }.listRowInsets(EdgeInsets()) }
            Section {
                TextField("Anything else moderators should know? (optional)", text: $details, axis: .vertical)
                    .lineLimit(3...6)
            } footer: {
                Text("If a child is involved, please say so here.")
            }
            Section {
                Toggle("Also block \(target.member.name.firstWord)", isOn: $alsoBlock)
            } footer: {
                Text("You won't see each other's requests or comments, and neither of you can message the other. If one of you is on the other's case, that ends too.")
            }
            if error != nil { Section { ErrorNotice(text: error) }.listRowInsets(EdgeInsets()) }
        }
        .navigationTitle(target.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) {
                AsyncButton("Send") { await send() }.disabled(reason.isEmpty)
            }
        }
        .interactiveDismissDisabled(!details.isEmpty)
    }

    private func send() async {
        do {
            do {
                try await API.report(ReportRequest(
                    targetType: target.kind.rawValue, targetId: target.id, reason: reason,
                    description: String(details.trimmed.prefix(1000)).nilIfEmpty))
            } catch let error as APIError where error.status == 409 {
                // Already reported by this member. Carry on, so the block still happens.
            }
            if alsoBlock { try await session.block(target.member.id, name: target.member.name) }
            sent = true
        } catch {
            self.error = error.shown
        }
    }
}

extension View {
    /// Shows the report form for whatever `target` is set to.
    func reporting(_ target: Binding<ReportTarget?>) -> some View {
        sheet(item: target) { ReportView(target: $0) }
    }

    /// Asks before blocking, then blocks and runs `done`.
    func blocking(_ member: Binding<MemberRef?>, done: @escaping () -> Void = {}) -> some View {
        modifier(BlockConfirmation(member: member, done: done))
    }
}

private struct BlockConfirmation: ViewModifier {
    @Binding var member: MemberRef?
    let done: () -> Void
    @Environment(SessionStore.self) private var session
    @State private var error: String?

    func body(content: Content) -> some View {
        content
            .alert(
                "Block \(member?.name.firstWord ?? "")?",
                isPresented: Binding { member != nil } set: { if !$0 { member = nil } },
                presenting: member
            ) { member in
                Button("Block", role: .destructive) {
                    Task {
                        do {
                            try await session.block(member.id, name: member.name)
                            done()
                        } catch {
                            self.error = error.shown
                        }
                    }
                }
                Button("Cancel", role: .cancel) {}
            } message: { _ in
                Text("You won't see each other's requests or comments, and neither of you can message the other. If one of you is on the other's case, that ends too. You can undo this in Me.")
            }
            .alert("Couldn't block", isPresented: Binding { error != nil } set: { if !$0 { error = nil } }) {
            } message: {
                Text(error ?? "")
            }
    }
}
