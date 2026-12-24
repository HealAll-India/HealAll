import Observation
import UIKit
import UserNotifications

/// Apple push notifications for new messages, comments and offers of help.
///
/// Asked for only when the member turns them on (guideline 4.5.4): the app
/// works the same without them.
@MainActor @Observable
final class PushService {
    static let shared = PushService()

    enum State: Equatable {
        case off, on, denied
        /// The server doesn't send iPhone notifications yet, or couldn't be reached.
        case unavailable
    }

    private(set) var state = State.off
    private let wantedKey = "wantsNotifications"
    private var token: String?

    private var wanted: Bool {
        get { UserDefaults.standard.bool(forKey: wantedKey) }
        set { UserDefaults.standard.set(newValue, forKey: wantedKey) }
    }

    func turnOn() async {
        let allowed = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
        guard allowed == true else {
            state = .denied
            return
        }
        wanted = true
        UIApplication.shared.registerForRemoteNotifications()
    }

    func turnOff() async {
        wanted = false
        await unregister()
        state = .off
    }

    /// Called whenever the app opens: Apple can change the token at any time.
    func refreshRegistration() async {
        guard wanted else { return }
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else {
            state = .denied
            return
        }
        UIApplication.shared.registerForRemoteNotifications()
    }

    func received(token: String) async {
        self.token = token
        guard wanted, SessionStore.shared.isSignedIn else { return }
        do {
            try await API.registerDevice(DeviceTokenRequest(token: token, environment: Self.environment))
            state = .on
        } catch {
            state = .unavailable
        }
    }

    func failed() { if wanted { state = .unavailable } }

    /// Stops this phone's notifications for the member who is signing out.
    func unregister() async {
        if let token {
            try? await API.removeDevice(DeviceTokenRequest(token: token, environment: Self.environment))
        }
        UIApplication.shared.unregisterForRemoteNotifications()
        token = nil
    }

    private static var environment: String {
        #if DEBUG
        return "sandbox"
        #else
        return "production"
        #endif
    }
}
