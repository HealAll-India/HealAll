import SwiftUI

struct NotificationSettingsView: View {
    @State private var push = PushService.shared
    @Environment(\.openURL) private var openURL

    var body: some View {
        Form {
            Section {
                switch push.state {
                case .on: AsyncButton("Turn off notifications", role: .destructive) { await push.turnOff() }
                case .off, .unavailable:
                    AsyncButton("Turn on notifications") { await push.turnOn() }
                case .denied:
                    Button("Open Settings") { openURL(URL(string: UIApplication.openNotificationSettingsURLString)!) }
                }
            } footer: {
                Text(footer)
            }
        }
        .navigationTitle("Notifications")
        .navigationBarTitleDisplayMode(.inline)
    }

    private var footer: String {
        switch push.state {
        case .off:
            "Hear about new messages, comments and offers of help. We never put what someone wrote in a notification, and never send adverts."
        case .on: "On for this iPhone: new messages, comments and offers of help."
        case .denied: "Notifications are off for HealAll in your iPhone's settings."
        case .unavailable: "We couldn't turn notifications on right now. Please try again later."
        }
    }
}

struct PrivacyView: View {
    @State var privacy: PrivacySettings
    let changed: () async -> Void
    @State private var error: String?

    var body: some View {
        Form {
            Section {
                Toggle("Show my email", isOn: $privacy.showEmail)
                Toggle("Show my phone number", isOn: $privacy.showPhone)
                Toggle("Show my city", isOn: $privacy.showFullCity)
            } header: {
                Text("On my profile")
            } footer: {
                VStack(alignment: .leading) {
                    Text("Other members see these when they open your profile.")
                    ErrorNotice(text: error)
                }
            }
        }
        .navigationTitle("Privacy")
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: privacy) { old, new in Task { await save(old, new) } }
    }

    private func save(_ old: PrivacySettings, _ new: PrivacySettings) async {
        do {
            _ = try await API.updatePrivacy(new)
            error = nil
            await changed()
        } catch {
            self.error = error.shown
        }
    }
}

struct BlockedView: View {
    @Environment(SessionStore.self) private var session
    @State private var error: String?

    var body: some View {
        List {
            ErrorNotice(text: error)
            ForEach(session.blocked.sorted { $0.uuidString < $1.uuidString }, id: \.self) { id in
                HStack {
                    let name = BlockedNames.name(for: id) ?? "Member blocked on another device"
                    Avatar(name: name, size: 36)
                    Text(name)
                    Spacer()
                    AsyncButton("Unblock") {
                        do { try await session.unblock(id) } catch { self.error = error.shown }
                    }
                    .buttonStyle(.borderless)
                }
            }
        }
        .overlay {
            if session.blocked.isEmpty {
                ContentUnavailableView(
                    "Nobody blocked", systemImage: "hand.raised",
                    description: Text("Block someone from their profile, a chat or anything they posted."))
            }
        }
        .navigationTitle("Blocked members")
        .navigationBarTitleDisplayMode(.inline)
        .task { await session.refresh() }
    }
}

/// Permanent deletion, inside the app (guideline 5.1.1(v)).
struct DeleteAccountView: View {
    @Environment(SessionStore.self) private var session
    @State private var typed = ""
    @State private var error: String?

    var body: some View {
        Form {
            Section {
                Text("This permanently deletes your profile, requests, comments and messages. It can't be undone.")
            }
            Section {
                TextField("DELETE", text: $typed)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("confirm-delete")
            } header: {
                Text("Type DELETE to confirm")
            }
            Section {
                AsyncButton("Delete my account", role: .destructive) {
                    do { try await session.deleteAccount() } catch { self.error = error.shown }
                }
                .disabled(typed.trimmed != "DELETE")
            } footer: {
                ErrorNotice(text: error)
            }
        }
        .navigationTitle("Delete account")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Emergency numbers, the rules, and how to reach HealAll.
struct AboutView: View {
    @State private var page: WebPage?

    var body: some View {
        List {
            Section("In an emergency") { CrisisNote().listRowInsets(EdgeInsets()) }
            if AppConfig.communityIsOpen {
                Section {
                    Button { page = WebPage(url: AppConfig.page("community")) } label: {
                        Label { Text("Community on WhatsApp") } icon: {
                            // WhatsApp's own logo file, unchanged. It has no size of its own.
                            Image("WhatsApp").resizable().scaledToFit().frame(width: 24, height: 24).accessibilityHidden(true)
                        }
                    }
                } footer: {
                    Text("Others in the group will see your phone number.")
                }
            }
            Section("Rules") {
                link("Community guidelines", "community-guidelines.pdf")
                link("Terms", "terms")
                link("Privacy policy", "privacy-policy")
                link("Child safety", "child-safety")
            }
            Section {
                Link("Email us", destination: AppConfig.mailto(subject: "HealAll iPhone app"))
            } header: {
                Text("Contact")
            } footer: {
                Text("\(AppConfig.supportEmail)\nTo report something someone posted, press and hold it, or open its menu, and choose Report.")
            }
            Section {
                LabeledContent("Version", value: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "")
            }
        }
        .navigationTitle("Help and rules")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $page) { SafariView(url: $0.url).ignoresSafeArea() }
    }

    private func link(_ title: String, _ path: String) -> some View {
        Button(title) { page = WebPage(url: AppConfig.page(path)) }
    }
}
