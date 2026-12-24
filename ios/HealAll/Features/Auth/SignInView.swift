import SwiftUI

/// Signing in with a one-time code sent by email. Works for every member,
/// including those who joined the website with Google.
struct SignInView: View {
    let join: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var email = ""
    @State private var codeSent = false
    @State private var error: String?
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Email", text: $email)
                        .textContentType(.emailAddress)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($focused)
                        .submitLabel(.continue)
                        .onSubmit { Task { await send() } }
                } footer: {
                    Text("Use the email on your HealAll account. If you joined with Google, use your Google email. We'll send you a 6-digit code.")
                }
                Section {
                    AsyncButton { await send() } label: { Text("Email me a code") }
                        .buttonStyle(.healPrimary)
                        .disabled(!Format.looksLikeEmail(email))
                } footer: {
                    ErrorNotice(text: error)
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
                Section { Button("New here? Join with an invite", action: join) }
            }
            .navigationTitle("Sign in")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
            .navigationDestination(isPresented: $codeSent) {
                CodeView(email: email.trimmed) { try await API.signIn(email: email.trimmed, code: $0) }
            }
            .onAppear { focused = true }
        }
    }

    private func send() async {
        guard Format.looksLikeEmail(email) else { return }
        error = nil
        do {
            try await API.sendCode(to: email.trimmed)
            codeSent = true
        } catch {
            self.error = error.shown
        }
    }
}

/// Six digits from the email. iOS offers the code above the keyboard.
struct CodeView: View {
    let email: String
    let submit: (String) async throws -> StoredSession

    @Environment(SessionStore.self) private var session
    @State private var code = ""
    @State private var error: String?
    @State private var busy = false
    @State private var resent = false
    @FocusState private var focused: Bool

    var body: some View {
        Form {
            Section {
                TextField("000000", text: $code)
                    .font(.system(.largeTitle, design: .monospaced, weight: .semibold))
                    .multilineTextAlignment(.center)
                    .textContentType(.oneTimeCode)
                    .keyboardType(.numberPad)
                    .focused($focused)
                    .disabled(busy)
                    .accessibilityLabel("6-digit code")
                    .accessibilityIdentifier("code")
                    .onChange(of: code) { _, typed in
                        let digits = String(typed.filter(\.isNumber).prefix(6))
                        if digits != typed { code = digits }
                        if digits.count == 6 { Task { await verify(digits) } }
                    }
            } header: {
                Text("Enter the code we sent to \(email)").textCase(nil)
            } footer: {
                if busy { ProgressView().frame(maxWidth: .infinity) } else { ErrorNotice(text: error) }
            }
            Section {
                AsyncButton(resent ? "New code sent" : "Send a new code") { await resend() }.disabled(resent)
            } footer: {
                Text("The code works for 10 minutes. If it doesn't arrive, check your spam folder. If you have no HealAll account with this email, no code is sent.")
            }
        }
        .navigationTitle("Check your email")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { focused = true }
    }

    private func verify(_ code: String) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        error = nil
        do {
            session.start(try await submit(code))
        } catch {
            self.error = error.shown
            self.code = ""
            focused = true
        }
    }

    private func resend() async {
        error = nil
        do {
            try await API.sendCode(to: email)
            resent = true
        } catch {
            self.error = error.shown
        }
    }
}
