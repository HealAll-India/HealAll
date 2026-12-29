import SwiftUI

/// Live requests this member asked for or is helping with.
struct CasesView: View {
    @State private var cases: Loadable<[HelpCase]> = .loading

    var body: some View {
        List {
            switch cases {
            case .loading: ProgressView().frame(maxWidth: .infinity)
            case .failed(let message): LoadFailure(message: message, retry: load)
            case .loaded(let cases) where cases.isEmpty:
                ContentUnavailableView(
                    "No cases yet", systemImage: "person.2",
                    description: Text("When a request goes live it becomes a case, so everyone helping can follow it."))
            case .loaded(let cases):
                ForEach(cases) { item in
                    NavigationLink(value: Route.helpCase(item.id)) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(item.post.title).font(.headline)
                            CaseLine(item: item)
                        }
                    }
                }
            }
        }
        .navigationTitle("Cases")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
    }

    private func load() async {
        do {
            cases = .loaded(try await API.cases())
        } catch {
            if let message = error.shown, cases.value == nil { cases = .failed(message) }
        }
    }
}

private struct CaseLine: View {
    let item: HelpCase

    var body: some View {
        let status = StatusMeta.helpCase(item.status)
        HStack {
            Label(status.label, systemImage: status.icon).labelStyle(TightLabelStyle()).foregroundStyle(status.tint)
            Text(Format.plural(item.helperCount, "helper")).foregroundStyle(Theme.muted)
            if item.isAnyoneWaiting { Text("\(item.waitingCount ?? 0) waiting for you").foregroundStyle(Theme.warning) }
        }
        .font(.footnote)
    }
}

/// One case: its notes, and closing it once the help arrived.
struct CaseView: View {
    let id: UUID

    @Environment(SessionStore.self) private var session
    @State private var item: Loadable<HelpCase> = .loading
    @State private var notes: [CaseNote] = []
    @State private var note = ""
    @State private var closing = false
    @State private var error: String?

    var body: some View {
        List {
            switch item {
            case .loading: ProgressView().frame(maxWidth: .infinity)
            case .failed(let message): LoadFailure(message: message, retry: load)
            case .loaded(let item): details(item)
            }
        }
        .navigationTitle("Case")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .sheet(isPresented: $closing) { CloseCaseView(id: id) { await load() } }
    }

    @ViewBuilder private func details(_ item: HelpCase) -> some View {
        Section {
            NavigationLink(value: Route.post(item.post.id)) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(item.post.title).font(.headline)
                    CaseLine(item: item)
                    Text(StatusMeta.helpCase(item.status).detail).font(.footnote).foregroundStyle(Theme.muted)
                }
            }
            if item.isAnyoneWaiting {
                // The app can't answer them yet.
                Link(destination: AppConfig.caseURL(item.id)) {
                    Label(
                        "\(Format.plural(item.waitingCount ?? 0, "person wants", "people want")) to help. Answer on the website",
                        systemImage: "person.badge.plus")
                }
            }
            if let owner = item.owner { LabeledContent("Looked after by", value: owner.name) }
            if canClose(item) { Button("Close this case") { closing = true } }
            if item.isClosed && item.post.authorId == session.user?.id {
                AsyncButton("Reopen it") { await reopen() }
            }
        }
        if error != nil { ErrorNotice(text: error).listRowInsets(EdgeInsets()) }
        Section("Notes") {
            ForEach(notes) { note in
                VStack(alignment: .leading, spacing: 4) {
                    Text(note.body)
                    Text("\(note.author.name), \(Format.relative(note.createdAt))")
                        .font(.caption)
                        .foregroundStyle(Theme.muted)
                }
            }
            HStack {
                TextField("Add a note for everyone on the case", text: $note, axis: .vertical)
                AsyncButton("Add") { await add() }.disabled(note.trimmed.count < 2)
            }
        }
    }

    private func canClose(_ item: HelpCase) -> Bool {
        guard let me = session.user?.id else { return false }
        return (item.post.authorId == me || item.owner?.id == me) && !item.isClosed && item.status != "closure_requested"
    }

    private func load() async {
        do {
            item = .loaded(try await API.helpCase(id))
            notes = try await API.caseNotes(id)
        } catch {
            if let message = error.shown, item.value == nil { item = .failed(message) }
        }
    }

    private func add() async {
        error = nil
        do {
            notes.insert(try await API.addCaseNote(id, note.trimmed), at: 0)
            note = ""
        } catch {
            self.error = error.shown
        }
    }

    private func reopen() async {
        error = nil
        do { item = .loaded(try await API.reopenCase(id)) } catch { self.error = error.shown }
    }
}

private struct CloseCaseView: View {
    let id: UUID
    let closed: () async -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var resolution = "resolved"
    @State private var remarks = ""
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Picker("What happened?", selection: $resolution) {
                    Text("The help arrived").tag("resolved")
                    Text("I don't need it any more").tag("withdrawn")
                    Text("It went quiet").tag("stale")
                }
                .pickerStyle(.inline)
                Section {
                    TextField("How did it go?", text: $remarks, axis: .vertical).lineLimit(3...6)
                } footer: {
                    VStack(alignment: .leading) {
                        Text("The HealAll team reads this before the case is closed.")
                        ErrorNotice(text: error)
                    }
                }
            }
            .navigationTitle("Close case")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    AsyncButton("Send") { await close() }.disabled(remarks.trimmed.count < 5)
                }
            }
        }
    }

    private func close() async {
        error = nil
        do {
            try await API.closeCase(id, remarks: remarks.trimmed, resolution: resolution)
            await closed()
            dismiss()
        } catch {
            self.error = error.shown
        }
    }
}
