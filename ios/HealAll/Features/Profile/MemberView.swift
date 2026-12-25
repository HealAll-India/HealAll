import SwiftUI

/// Another member's profile.
struct MemberView: View {
    let id: UUID

    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var profile: Loadable<PublicProfile> = .loading
    @State private var asked = false
    @State private var error: String?
    @State private var reporting: ReportTarget?
    @State private var blocking: MemberRef?

    var body: some View {
        ScrollView {
            switch profile {
            case .loading: ProgressView().padding(60)
            case .failed(let message): LoadFailure(message: message, retry: load)
            case .loaded(let profile): details(profile)
            }
        }
        .background(Theme.background)
        .navigationTitle("Profile")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .reporting($reporting)
        .blocking($blocking) { dismiss() }
    }

    private func details(_ profile: PublicProfile) -> some View {
        let member = MemberRef(id: profile.id, name: profile.name, avatarUrl: profile.avatarUrl)
        return VStack(spacing: 14) {
            VStack(spacing: 8) {
                Avatar(name: profile.name, url: profile.avatarUrl, size: 96)
                Text(profile.name).font(.system(.title2, design: .serif, weight: .semibold))
                VerifiedBadge(level: profile.verificationLevel)
                if let city = profile.city { Text(city).font(.subheadline).foregroundStyle(Theme.muted) }
                if let bio = profile.bio?.nilIfEmpty { Text(bio).multilineTextAlignment(.center) }
                if !profile.skills.isEmpty { SkillTags(skills: profile.skills) }
            }
            .frame(maxWidth: .infinity)
            .card()
            if profile.id != session.user?.id {
                ErrorNotice(text: error)
                AsyncButton { await ask() } label: {
                    Label(asked ? "Request sent" : "Ask to message", systemImage: asked ? "checkmark" : "message")
                }
                .buttonStyle(.healPrimary)
                .disabled(asked)
                HStack {
                    Button("Report", systemImage: "flag") {
                        reporting = ReportTarget(kind: .user, id: profile.id, member: member)
                    }
                    Spacer()
                    Button("Block", systemImage: "hand.raised", role: .destructive) { blocking = member }
                        .foregroundStyle(Theme.danger)
                }
                .padding(.horizontal, 8)
                .frame(minHeight: 44)
            }
        }
        .padding()
    }

    private func load() async {
        do {
            profile = .loaded(try await API.member(id))
        } catch {
            if let message = error.shown { profile = .failed(message) }
        }
    }

    private func ask() async {
        error = nil
        do {
            try await API.askToMessage(id, about: nil)
            asked = true
        } catch {
            self.error = error.shown
        }
    }
}

struct MyRequestsView: View {
    @State private var posts: Loadable<[PostSummary]> = .loading

    var body: some View {
        List {
            switch posts {
            case .loading: ProgressView().frame(maxWidth: .infinity)
            case .failed(let message): LoadFailure(message: message, retry: load)
            case .loaded(let posts) where posts.isEmpty:
                ContentUnavailableView(
                    "No requests yet", systemImage: "doc.text", description: Text("What you ask for shows here."))
            case .loaded(let posts):
                ForEach(posts) { post in
                    NavigationLink(value: Route.post(post.id)) {
                        let status = StatusMeta.post(post.status)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(post.title).font(.headline)
                            HStack {
                                Label(status.label, systemImage: status.icon)
                                    .labelStyle(TightLabelStyle())
                                    .foregroundStyle(status.tint)
                                Text(Format.relative(post.createdAt)).foregroundStyle(Theme.muted)
                            }
                            .font(.footnote)
                        }
                    }
                }
            }
        }
        .navigationTitle("My requests")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
    }

    private func load() async {
        do {
            posts = .loaded(try await API.myPosts().items)
        } catch {
            if let message = error.shown, posts.value == nil { posts = .failed(message) }
        }
    }
}
