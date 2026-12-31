import SwiftUI

/// What people see before they sign in: what HealAll is, the news, and the way
/// in. Requests name real people in need, so only members can read them.
struct GuestHome: View {
    @Environment(SessionStore.self) private var session
    @State private var sheet: AuthSheet?

    enum AuthSheet: String, Identifiable {
        case signIn, join
        var id: String { rawValue }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    if let farewell = session.farewell { Notice(text: farewell) }
                    welcome
                    membersOnly
                }
                .padding(.horizontal)
                .padding(.bottom, 16)
            }
            .background(Theme.background)
            .navigationTitle("HealAll")
            .navigationDestination(for: Route.self) { $0.screen }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { AnnouncementsButton() }
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink { AboutView() } label: { Label("About", systemImage: "info.circle") }
                }
            }
            .task {
                // Shows the button once the server has announcements for visitors.
                if (try? await API.announcements(signedIn: false)) != nil, !session.isSignedIn { session.newsCount = 0 }
            }
            .safeAreaInset(edge: .bottom) { actions }
        }
        .sheet(item: $sheet) { sheet in
            switch sheet {
            case .signIn: SignInView { self.sheet = .join }
            case .join: JoinView { self.sheet = .signIn }
            }
        }
    }

    private var welcome: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("People near you, ready to help")
                .font(.system(.title2, design: .serif, weight: .semibold))
            Text("Ask for help, or give some. Every request is checked by members before others see it.")
                .font(.subheadline)
                .foregroundStyle(Theme.muted)
        }
        .card()
    }

    private var membersOnly: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Requests are for members", systemImage: "lock.fill").font(.headline)
            Text("They come from real people in need, so the list is for members only. Sign in to see who needs help near you.")
                .font(.subheadline)
                .foregroundStyle(Theme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private var actions: some View {
        HStack(spacing: 12) {
            Button("Join") { sheet = .join }.buttonStyle(GuestButtonStyle())
            Button("Sign in") { sheet = .signIn }.buttonStyle(.healPrimary)
        }
        .padding(.horizontal)
        .padding(.vertical, 10)
        .background(.bar)
    }
}

private struct GuestButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .foregroundStyle(Theme.primary)
            .frame(maxWidth: .infinity, minHeight: 50)
            .background(Theme.primarySoft, in: .capsule)
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}
