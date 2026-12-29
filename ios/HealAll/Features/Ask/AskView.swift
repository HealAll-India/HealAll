import SwiftUI

/// Asking for help: what, what kind, how soon, where.
struct AskView: View {
    @Environment(Router.self) private var router
    @Environment(\.dismiss) private var dismiss
    @State private var draft = PostDraft()
    @State private var error: String?
    @State private var discarding = false
    @State private var societies: [SocietyList.Item]?

    private var problem: String? {
        if draft.title.trimmed.count < 5 { return "Add a title of at least 5 letters." }
        if draft.description.trimmed.count < 20 { return "Describe what you need in at least 20 letters." }
        if draft.city.isEmpty { return "Choose your city." }
        if draft.address.trimmed.count < 3 { return "Add a landmark nearby." }
        if draft.pincode.wholeMatch(of: #/[1-9]\d{5}/#) == nil { return "Add a 6-digit pincode." }
        if draft.onBehalfOf != nil, !draft.onBehalfConsent { return "Confirm that they're OK with you asking." }
        return nil
    }

    private var needsCrisisNote: Bool {
        draft.category == "urgent" || draft.category == "emotional_support" || draft.urgency == "critical"
    }

    var body: some View {
        NavigationStack {
            Form {
                PostFields(title: $draft.title, details: $draft.description, category: $draft.category,
                           urgency: $draft.urgency)
                if needsCrisisNote { Section { CrisisNote() }.listRowInsets(EdgeInsets()) }
                if societies != nil { WhoForSection(who: $draft.onBehalfOf, consent: $draft.onBehalfConsent) }
                WhereSection(draft: $draft)
                if let societies { SocietySection(society: $draft.society, known: societies) }
                Section {
                    AsyncButton { await save(submit: true) } label: { Text("Send for approval") }
                        .buttonStyle(.healPrimary)
                        .accessibilityIdentifier("send-request")
                    AsyncButton { await save(submit: false) } label: {
                        Text("Save as a draft").frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.borderless)
                } footer: {
                    VStack(alignment: .leading, spacing: 8) {
                        ErrorNotice(text: error)
                        Text("Verified members check each request before it shows in the feed.")
                    }
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle("Ask for help")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { if draft == PostDraft() { dismiss() } else { discarding = true } }
                }
            }
            .confirmationDialog("Discard this request?", isPresented: $discarding, titleVisibility: .visible) {
                Button("Discard", role: .destructive) { dismiss() }
            }
        }
        .interactiveDismissDisabled(draft != PostDraft())
        .task(id: draft.city) {
            // Stays nil on a server that would drop these answers.
            if let found = try? await API.societies(in: draft.city.nilIfEmpty) { societies = found }
        }
    }

    private func save(submit: Bool) async {
        error = problem
        guard error == nil else { return }
        var ready = draft
        ready.title = draft.title.trimmed
        ready.description = draft.description.trimmed
        ready.address = draft.address.trimmed
        ready.society = draft.society?.trimmed.nilIfEmpty
        do {
            let created = try await API.createPost(ready)
            guard ready.isWhole(in: created) else {
                _ = try? await API.deletePost(created.id)
                error = "HealAll is being updated, so your request wasn't sent. Please try again in a few minutes."
                return
            }
            if submit {
                // If only this step fails, the request is safe as a draft and
                // its own screen offers to send it again.
                _ = try? await API.submitPost(created.id)
            }
            router.open("/posts/\(created.id.path)")
        } catch {
            self.error = error.shown
        }
    }
}

/// The fields shared by asking and editing.
struct PostFields: View {
    @Binding var title: String
    @Binding var details: String
    @Binding var category: String
    @Binding var urgency: String

    var body: some View {
        Section("What do you need?") {
            TextField("Title", text: $title, prompt: Text("B+ blood needed at AIIMS by 6 PM"), axis: .vertical)
                .accessibilityIdentifier("title")
            TextField("Details", text: $details,
                      prompt: Text("Who it's for, what exactly is needed, and the deadline"), axis: .vertical)
                .lineLimit(4...10)
                .accessibilityIdentifier("details")
        }
        Section("What kind of help?") {
            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                ForEach(CategoryMeta.all) { tile($0) }
            }
            .listRowInsets(EdgeInsets())
            .listRowBackground(Color.clear)
            .sensoryFeedback(.selection, trigger: category)
        }
        Section {
            Picker("How soon?", selection: $urgency) {
                ForEach(UrgencyMeta.all) { Text($0.label).tag($0.value) }
            }
            .pickerStyle(.segmented)
        } header: {
            Text("How soon?")
        } footer: {
            Text(UrgencyMeta.hint(urgency))
        }
    }

    private func tile(_ meta: CategoryMeta) -> some View {
        let selected = category == meta.value
        return Button { category = meta.value } label: {
            VStack(alignment: .leading, spacing: 4) {
                Image(systemName: meta.icon).font(.title3).foregroundStyle(meta.tint)
                Text(meta.label).font(.subheadline.weight(.semibold)).foregroundStyle(.primary)
                Text(meta.hint).font(.caption).foregroundStyle(Theme.muted).multilineTextAlignment(.leading)
            }
            .frame(maxWidth: .infinity, minHeight: 84, alignment: .topLeading)
            .padding(12)
            .background(Theme.surface, in: .rect(cornerRadius: 14))
            .overlay {
                RoundedRectangle(cornerRadius: 14)
                    .strokeBorder(selected ? Theme.primary : Theme.border, lineWidth: selected ? 2 : 1)
            }
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// Changing a draft, or a request a reviewer sent back for more details.
struct EditPostView: View {
    let post: PostDetail
    let saved: (PostDetail) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var title: String
    @State private var details: String
    @State private var category: String
    @State private var urgency: String
    @State private var address: String
    @State private var pincode: String
    @State private var error: String?

    init(post: PostDetail, saved: @escaping (PostDetail) -> Void) {
        self.post = post
        self.saved = saved
        _title = State(initialValue: post.title)
        _details = State(initialValue: post.description)
        _category = State(initialValue: post.category)
        _urgency = State(initialValue: post.urgency)
        _address = State(initialValue: post.address ?? "")
        _pincode = State(initialValue: post.pincode ?? "")
    }

    var body: some View {
        NavigationStack {
            Form {
                PostFields(title: $title, details: $details, category: $category, urgency: $urgency)
                Section {
                    TextField("Nearest landmark", text: $address)
                    TextField("Pincode", text: $pincode).keyboardType(.numberPad)
                } header: {
                    Text("Where?")
                } footer: {
                    ErrorNotice(text: error)
                }
            }
            .navigationTitle("Edit request")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { AsyncButton("Save") { await save() } }
            }
        }
        .interactiveDismissDisabled()
    }

    private func save() async {
        do {
            saved(try await API.updatePost(post.id, PostUpdate(
                title: title.trimmed, description: details.trimmed, category: category, urgency: urgency,
                address: address.trimmed, pincode: pincode.trimmed)))
            dismiss()
        } catch {
            self.error = error.shown
        }
    }
}
