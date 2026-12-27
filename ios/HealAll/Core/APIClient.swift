import Foundation

struct APIError: LocalizedError, Equatable {
    let message: String
    var status = 0
    var code: String?

    var errorDescription: String? { message }

    static let unreachable = APIError(
        message: "We can't reach HealAll right now. Check your connection and try again.", code: "NETWORK_ERROR")
    static let sessionEnded = APIError(
        message: "Your session has ended. Please sign in again.", status: 401, code: "SESSION_ENDED")

    static func unavailable(_ status: Int) -> APIError {
        APIError(
            message: "HealAll is temporarily unavailable. Please try again in a few minutes.",
            status: status, code: "SERVICE_UNAVAILABLE")
    }
}

extension Notification.Name {
    /// The API refused to renew the session: the member has to sign in again.
    static let sessionEnded = Notification.Name("HealAllSessionEnded")
}

/// Calls the HealAll API, attaching and renewing the member's session.
///
/// The access token lasts 15 minutes. It is renewed once, shared by every
/// request that needs it, with the refresh cookie the API set at sign-in.
/// Cookies are handled by hand so that token lives in the Keychain and not in
/// the system cookie store.
actor APIClient {
    static let shared = APIClient(vault: .shared)
    static let refreshCookie = "healall_refresh"

    private let vault: SessionVault
    private let session: URLSession
    private var renewal: Task<Void, Error>?

    init(vault: SessionVault, configuration: URLSessionConfiguration = .ephemeral) {
        self.vault = vault
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.timeoutIntervalForRequest = 30
        configuration.waitsForConnectivity = false
        session = URLSession(configuration: configuration)
    }

    // MARK: Requests

    func get<Response: Decodable>(
        _ path: String, query: [String: String?] = [:], signedIn: Bool = true
    ) async throws -> Response {
        try decode(await perform("GET", path, query: query, signedIn: signedIn))
    }

    func post<Response: Decodable>(
        _ path: String, body: (any Encodable)? = nil, signedIn: Bool = true
    ) async throws -> Response {
        try decode(await perform("POST", path, body: body, signedIn: signedIn))
    }

    func patch<Response: Decodable>(_ path: String, body: any Encodable) async throws -> Response {
        try decode(await perform("PATCH", path, body: body))
    }

    func delete<Response: Decodable>(_ path: String) async throws -> Response {
        try decode(await perform("DELETE", path))
    }

    /// For calls whose answer has no body the app needs.
    func run(_ method: String, _ path: String, body: (any Encodable)? = nil) async throws {
        _ = try await perform(method, path, body: body)
    }

    /// Sign-in calls: returns the answer and the refresh token from its cookie.
    func signIn<Response: Decodable>(_ path: String, body: any Encodable) async throws -> (Response, String?) {
        let (data, response) = try await transport(request("POST", path, body: body))
        let checked = try check(data, response)
        return (try decode(checked), Self.refreshToken(in: response, for: AppConfig.apiBaseURL))
    }

    /// PUTs a file to a storage link the API signed. The type and size must
    /// match what was signed, and no HealAll token goes along.
    func upload(_ data: Data, contentType: String, to url: URL) async throws {
        var request = URLRequest(url: url)
        request.httpMethod = "PUT"
        request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        let response: URLResponse
        do {
            (_, response) = try await session.upload(for: request, from: data)
        } catch {
            throw Self.networkError(error)
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            throw APIError(message: "We couldn't upload your photo. Please try again.", status: status)
        }
    }

    // MARK: Plumbing

    private func perform(
        _ method: String, _ path: String, query: [String: String?] = [:],
        body: (any Encodable)? = nil, signedIn: Bool = true
    ) async throws -> Data {
        guard signedIn else {
            let (data, response) = try await transport(request(method, path, query: query, body: body))
            return try check(data, response)
        }
        guard var current = vault.current else { throw APIError.sessionEnded }
        if Self.isExpiring(current.accessToken) {
            try await renew(current)
            guard let renewed = vault.current else { throw APIError.sessionEnded }
            current = renewed
        }
        var call = try request(method, path, query: query, body: body)
        call.setValue("Bearer \(current.accessToken)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await transport(call)
        guard response.statusCode == 401, Self.envelope(data) != nil else { return try check(data, response) }

        // Refused before it ran, so it is safe to send once more with a new token.
        try await renew(current)
        guard let renewed = vault.current else { throw APIError.sessionEnded }
        call.setValue("Bearer \(renewed.accessToken)", forHTTPHeaderField: "Authorization")
        let (retried, retryResponse) = try await transport(call)
        if retryResponse.statusCode == 401 { endSession(renewed) }
        return try check(retried, retryResponse)
    }

    private func request(
        _ method: String, _ path: String, query: [String: String?] = [:], body: (any Encodable)? = nil
    ) throws -> URLRequest {
        var parts = URLComponents(url: AppConfig.apiBaseURL.appending(path: path), resolvingAgainstBaseURL: false)!
        let items = query.compactMap { name, value -> URLQueryItem? in
            guard let value, !value.isEmpty else { return nil }
            return URLQueryItem(name: name, value: value)
        }
        if !items.isEmpty { parts.queryItems = items.sorted { $0.name < $1.name } }
        // URLComponents leaves "+" alone, which servers read as a space.
        parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        var request = URLRequest(url: parts.url!)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpBody = try APICoding.encoder.encode(body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return request
    }

    private func transport(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw APIError.unreachable }
            return (data, http)
        } catch {
            throw Self.networkError(error)
        }
    }

    private func decode<Response: Decodable>(_ data: Data) throws -> Response {
        do {
            return try APICoding.decoder.decode(Response.self, from: data)
        } catch {
            // A page from a proxy, or an answer this version doesn't understand.
            throw APIError.unavailable(200)
        }
    }

    private func check(_ data: Data, _ response: HTTPURLResponse) throws -> Data {
        guard !(200..<300).contains(response.statusCode) else { return data }
        guard let envelope = Self.envelope(data) else { throw APIError.unavailable(response.statusCode) }
        throw APIError(message: envelope.readableMessage, status: response.statusCode, code: envelope.code)
    }

    // MARK: Renewing

    private func renew(_ stale: StoredSession) async throws {
        // Another request may have renewed while this one was in flight.
        if let current = vault.current, current.accessToken != stale.accessToken { return }
        if let renewal { return try await renewal.value }
        let task = Task { try await self.requestRenewal(stale) }
        renewal = task
        defer { renewal = nil }
        try await task.value
    }

    private func requestRenewal(_ stale: StoredSession) async throws {
        guard let refreshToken = stale.refreshToken else {
            endSession(stale)
            throw APIError.sessionEnded
        }
        var call = try request("POST", "/v1/auth/refresh")
        call.setValue("\(Self.refreshCookie)=\(refreshToken)", forHTTPHeaderField: "Cookie")
        let (data, response) = try await transport(call)
        // Only the API's own refusal ends the session. An outage doesn't.
        if [401, 410].contains(response.statusCode), Self.envelope(data) != nil {
            endSession(stale)
            throw APIError.sessionEnded
        }
        let renewed: TokenResponse = try decode(check(data, response))
        vault.update(ifRefreshToken: refreshToken) {
            $0.accessToken = renewed.accessToken
            $0.user = renewed.user
        }
    }

    private func endSession(_ ended: StoredSession) {
        guard vault.current?.refreshToken == ended.refreshToken else { return }
        vault.clear()
        NotificationCenter.default.post(name: .sessionEnded, object: nil)
    }

    // MARK: Helpers

    static func networkError(_ error: Error) -> Error {
        if error is APIError || error is CancellationError { return error }
        if (error as? URLError)?.code == .cancelled { return CancellationError() }
        return APIError.unreachable
    }

    static func refreshToken(in response: HTTPURLResponse, for url: URL) -> String? {
        guard let header = response.value(forHTTPHeaderField: "Set-Cookie") else { return nil }
        return HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": header], for: url)
            .first { $0.name == refreshCookie }?.value
    }

    /// Whether a JWT expires within 30 seconds. Unreadable tokens are sent as they are.
    static func isExpiring(_ token: String, now: Date = .now) -> Bool {
        let parts = token.split(separator: ".")
        guard parts.count == 3 else { return false }
        var payload = parts[1].replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        payload += String(repeating: "=", count: (4 - payload.count % 4) % 4)
        struct Claims: Decodable { let exp: Double? }
        guard let data = Data(base64Encoded: payload),
              let expiry = try? JSONDecoder().decode(Claims.self, from: data).exp else { return false }
        return expiry - 30 <= now.timeIntervalSince1970
    }

    struct ErrorEnvelope: Decodable {
        struct Detail: Decodable {
            let field: String?
            let message: String?
        }
        struct Info: Decodable {
            let code: String?
            let message: String?
            let details: [Detail]?

            enum CodingKeys: CodingKey { case code, message, details }

            init(from decoder: Decoder) throws {
                let values = try decoder.container(keyedBy: CodingKeys.self)
                code = try? values.decode(String.self, forKey: .code)
                message = try? values.decode(String.self, forKey: .message)
                details = try? values.decode([Detail].self, forKey: .details)
            }

            /// The first field problem when the server only says "Request validation failed".
            var readableMessage: String {
                if code == "VALIDATION_ERROR", let detail = details?.first, let text = detail.message {
                    let clean = text.replacingOccurrences(of: "Value error, ", with: "")
                    guard let field = detail.field?.split(separator: ".").last, clean == text else { return clean }
                    return "\(field.replacingOccurrences(of: "_", with: " ").capitalizedFirst): \(clean)"
                }
                return message ?? "Something went wrong. Please try again."
            }
        }
        let error: Info
    }

    static func envelope(_ data: Data) -> ErrorEnvelope.Info? {
        try? JSONDecoder().decode(ErrorEnvelope.self, from: data).error
    }
}
