import SwiftUI

@main
struct HealAllApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @State private var session = SessionStore.shared
    @State private var router = Router.shared

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(session)
                .environment(router)
                .tint(Theme.primary)
        }
    }
}

struct RootView: View {
    @Environment(SessionStore.self) private var session

    var body: some View {
        Group {
            if session.isSignedIn { MainTabs() } else { GuestHome() }
        }
        .animation(.default, value: session.isSignedIn)
    }
}

struct MainTabs: View {
    @Environment(SessionStore.self) private var session
    @Environment(Router.self) private var router
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        @Bindable var router = router
        TabView(selection: $router.tab) {
            tab(.feed, "Feed", "house.fill") { FeedView() }
            tab(.verify, "Verify", "checkmark.circle.fill") { VerifyView() }.badge(session.voteCount)
            tab(.messages, "Messages", "message.fill") { InboxView() }.badge(session.requestCount)
            tab(.me, "Me", "person.fill") { MeView() }
        }
        .sheet(isPresented: $router.asking) { AskView() }
        .task(id: scenePhase) {
            guard scenePhase == .active else { return }
            await session.refresh()
            await PushService.shared.refreshRegistration()
        }
    }

    private func tab<Content: View>(
        _ tab: Router.Tab, _ title: String, _ icon: String, @ViewBuilder content: () -> Content
    ) -> some View {
        NavigationStack(path: router.path(for: tab)) {
            content().navigationDestination(for: Route.self) { $0.screen }
        }
        .tabItem { Label(title, systemImage: icon) }
        .tag(tab)
    }
}
