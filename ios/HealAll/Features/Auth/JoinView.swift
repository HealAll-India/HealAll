import SwiftUI

/// Sign-up: an invite code (unless the team has opened sign-up), a few details,
/// and agreeing to the rules.
struct JoinView: View {
    let signIn: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var form = SignupRequest(
        name: "", phone: "", email: "", city: "", ageRange: "", inviteCode: "", roles: ["help_seeker"])
    @State private var phone = ""
    @State private var agreed = false
    /// Stays true if the API can't say, so the form never offers what the server would refuse.
    @State private var inviteRequired = true
    /// Sign-up is open, but the bot check for joining without a code only runs on the website.
    @State private var joinsOnWebsite = false
    @State private var codeSent = false
    @State private var error: String?
    @State private var page: WebPage?

    private static let ages = ["18-24", "25-34", "35-44", "45+"]

    private var isReady: Bool {
        hasUsableCode && form.name.trimmed.count >= 2 && Format.looksLikeEmail(form.email)
            && !phone.isEmpty && !form.city.isEmpty && !form.ageRange.isEmpty && !form.roles.isEmpty && agreed
    }

    private var hasUsableCode: Bool {
        let code = form.inviteCode.trimmed
        return code.count >= 5 || (!inviteRequired && code.isEmpty)
    }

    private var codeHint: String {
        if joinsOnWebsite { return "No code? Join on our website, then sign in here." }
        return inviteRequired
            ? "No code? Ask the HealAll team at \(AppConfig.supportEmail)."
            : "You don't need a code. If someone gave you one, add it here."
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Invite code", text: $form.inviteCode, prompt: Text("HEAL-XXXXXXXX"))
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                        .accessibilityIdentifier("invite")
                } header: {
                    Text(inviteRequired ? "Invite code" : "Invite code (optional)")
                } footer: {
                    Text(codeHint)
                }
                if joinsOnWebsite {
                    Section {
                        Button("Join without a code on our website") { page = WebPage(url: AppConfig.page("signup")) }
                    }
                }
                Section("About you") {
                    TextField("Full name", text: $form.name).textContentType(.name)
                    TextField("Email", text: $form.email)
                        .textContentType(.emailAddress)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    TextField("Mobile number", text: $phone).textContentType(.telephoneNumber).keyboardType(.phonePad)
                    CityRow(city: $form.city)
                    Picker("Age", selection: $form.ageRange) {
                        if form.ageRange.isEmpty { Text("Choose").tag("") }
                        ForEach(Self.ages, id: \.self) { Text($0).tag($0) }
                    }
                }
                Section("I want to") {
                    role("help_seeker", "Ask for help")
                    role("helper", "Offer help")
                }
                Section {
                    Toggle("I'm 18 or over and I agree to the terms and the community guidelines", isOn: $agreed)
                        .accessibilityIdentifier("agree")
                    Button("Terms") { page = WebPage(url: AppConfig.page("terms")) }
                    Button("Community guidelines") { page = WebPage(url: AppConfig.page("community-guidelines.pdf")) }
                    Button("Privacy policy") { page = WebPage(url: AppConfig.page("privacy-policy")) }
                } footer: {
                    Text("HealAll has no tolerance for abuse, harassment or scams. Posting any of them gets an account removed.")
                }
                Section {
                    AsyncButton { await join() } label: { Text("Join HealAll") }
                        .buttonStyle(.healPrimary)
                        .disabled(!isReady)
                } footer: {
                    ErrorNotice(text: error)
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
                Section { Button("Already a member? Sign in", action: signIn) }
            }
            .navigationTitle("Join HealAll")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
            .navigationDestination(isPresented: $codeSent) {
                CodeView(email: form.email.trimmed) { try await API.confirmEmail(form.email.trimmed, code: $0) }
            }
            .task { await checkInvite() }
            .sheet(item: $page) { SafariView(url: $0.url).ignoresSafeArea() }
        }
    }

    private func role(_ value: String, _ label: String) -> some View {
        Toggle(label, isOn: Binding { form.roles.contains(value) } set: { isOn in
            form.roles.removeAll { $0 == value }
            if isOn { form.roles.append(value) }
        })
    }

    private func join() async {
        error = nil
        guard let number = Format.indianPhone(phone) else {
            error = "Enter a 10-digit Indian mobile number."
            return
        }
        form.phone = number
        form.name = form.name.trimmed
        form.email = form.email.trimmed
        form.inviteCode = form.inviteCode.trimmed
        do {
            try await API.signUp(form)
            codeSent = true
        } catch {
            self.error = error.shown
            await checkInvite()
        }
    }

    private func checkInvite() async {
        let mode = try? await API.signupMode()
        joinsOnWebsite = mode?.inviteRequired == false && mode?.botCheckSiteKey != nil
        inviteRequired = mode?.inviteRequired ?? true || joinsOnWebsite
    }
}
