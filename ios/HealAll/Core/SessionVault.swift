import Foundation
import Security

/// What the app keeps to stay signed in.
struct StoredSession: Codable, Equatable {
    var accessToken: String
    /// The value of the API's httpOnly refresh cookie. Lasts 30 days.
    var refreshToken: String?
    var user: UserInfo
}

/// The signed-in session, kept in the Keychain and never in plain files.
///
/// `ThisDeviceOnly` keeps it out of backups and off other devices.
final class SessionVault: @unchecked Sendable {
    static let shared = SessionVault()

    private let lock = NSLock()
    private var cached: StoredSession?
    private let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.healallindia.app.session",
        kSecAttrAccount as String: "current",
    ]

    private init() {
        // The Keychain outlives a deleted app. A fresh install starts signed out.
        let installedKey = "hasLaunchedBefore"
        if !UserDefaults.standard.bool(forKey: installedKey) {
            SecItemDelete(query as CFDictionary)
            UserDefaults.standard.set(true, forKey: installedKey)
        }
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-resetSession") { SecItemDelete(query as CFDictionary) }
        #endif
        cached = read()
    }

    var current: StoredSession? { lock.withLock { cached } }

    func save(_ session: StoredSession) {
        lock.withLock {
            cached = session
            write(session)
        }
    }

    func clear() {
        lock.withLock {
            cached = nil
            SecItemDelete(query as CFDictionary)
        }
    }

    /// Changes the stored session only if it still belongs to the sign-in that
    /// started the change, so a slow reply can't revive an old one.
    @discardableResult
    func update(ifRefreshToken refreshToken: String?, _ change: (inout StoredSession) -> Void) -> Bool {
        lock.withLock {
            guard var session = cached, session.refreshToken == refreshToken else { return false }
            change(&session)
            cached = session
            write(session)
            return true
        }
    }

    private func read() -> StoredSession? {
        var lookup = query
        lookup[kSecReturnData as String] = true
        lookup[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(lookup as CFDictionary, &item) == errSecSuccess, let data = item as? Data else {
            return nil
        }
        return try? JSONDecoder().decode(StoredSession.self, from: data)
    }

    private func write(_ session: StoredSession) {
        guard let data = try? JSONEncoder().encode(session) else { return }
        let values: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        if SecItemUpdate(query as CFDictionary, values as CFDictionary) == errSecItemNotFound {
            SecItemAdd(query.merging(values) { $1 } as CFDictionary, nil)
        }
    }
}
