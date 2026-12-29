import Foundation

/// Every API call the app makes, by name.
enum API {
    private static var client: APIClient { .shared }

    // MARK: Signing in

    static func sendCode(to email: String) async throws {
        let _: MessageOnly = try await client.post(
            "/v1/auth/resend-otp", body: CodeRequest(phoneOrEmail: email), signedIn: false)
    }

    static func signIn(email: String, code: String) async throws -> StoredSession {
        let (answer, refresh): (TokenResponse, String?) = try await client.signIn(
            "/v1/auth/token", body: CodeLogin(phoneOrEmail: email, otpCode: code))
        return StoredSession(accessToken: answer.accessToken, refreshToken: refresh, user: answer.user)
    }

    /// Whether joining needs an invite code right now.
    static func signupMode() async throws -> SignupMode {
        try await client.get("/v1/public/signup", signedIn: false)
    }

    static func signUp(_ form: SignupRequest) async throws {
        let _: SignupResponse = try await client.post("/v1/auth/signup", body: form, signedIn: false)
    }

    /// Confirms the email after sign-up, which also signs the new member in.
    static func confirmEmail(_ email: String, code: String) async throws -> StoredSession {
        let (answer, refresh): (VerifyOTPResponse, String?) = try await client.signIn(
            "/v1/auth/verify-otp", body: CodeLogin(phoneOrEmail: email, otpCode: code))
        guard let token = answer.accessToken, let user = answer.user else {
            throw APIError(message: answer.message)
        }
        return StoredSession(accessToken: token, refreshToken: refresh, user: user)
    }

    static func signOut() async throws { try await client.run("POST", "/v1/auth/logout") }

    // MARK: Requests for help

    static func feed(
        page: Int, city: String?, society: String?, category: String?, urgency: String?, search: String
    ) async throws -> FeedPage {
        try await client.get("/v1/feed", query: [
            "page": String(page), "city": city, "society": society, "category": category, "urgency": urgency, "search": search,
        ])
    }

    static func publicFeed(page: Int, category: String?) async throws -> FeedPage {
        try await client.get(
            "/v1/public/posts", query: ["page": String(page), "category": category], signedIn: false)
    }

    static func publicPost(_ id: UUID) async throws -> PostSummary {
        try await client.get("/v1/public/posts/\(id.path)", signedIn: false)
    }

    static func publicComments(_ id: UUID) async throws -> [Comment] {
        try await client.get("/v1/public/posts/\(id.path)/comments", signedIn: false)
    }

    static func post(_ id: UUID) async throws -> PostDetail { try await client.get("/v1/posts/\(id.path)") }

    static func myPosts(page: Int = 1) async throws -> FeedPage {
        try await client.get("/v1/posts", query: ["page": String(page), "per_page": "50"])
    }

    static func createPost(_ draft: PostDraft) async throws -> PostDetail {
        try await client.post("/v1/posts", body: draft)
    }

    static func updatePost(_ id: UUID, _ update: PostUpdate) async throws -> PostDetail {
        try await client.patch("/v1/posts/\(id.path)", body: update)
    }

    static func submitPost(_ id: UUID) async throws -> PostDetail {
        try await client.post("/v1/posts/\(id.path)/submit")
    }

    /// Fails on a server from before societies, which is how the app knows to
    /// leave out what that server would silently drop.
    static func societies(in city: String?) async throws -> [SocietyList.Item] {
        let list: SocietyList = try await client.get("/v1/feed/societies", query: city.map { ["city": $0] } ?? [:])
        return list.items
    }

    static func removeSociety(_ id: UUID) async throws -> PostDetail {
        try await client.delete("/v1/posts/\(id.path)/society")
    }

    static func deletePost(_ id: UUID) async throws { try await client.run("DELETE", "/v1/posts/\(id.path)") }

    static func comments(_ id: UUID) async throws -> [Comment] {
        try await client.get("/v1/posts/\(id.path)/comments")
    }

    static func addComment(_ id: UUID, _ text: String) async throws -> Comment {
        try await client.post("/v1/posts/\(id.path)/comments", body: TextBody(body: text))
    }

    static func deleteComment(_ id: UUID) async throws {
        try await client.run("DELETE", "/v1/comments/\(id.path)")
    }

    // MARK: Community verification

    static func voteQueue() async throws -> VoteQueue { try await client.get("/v1/community-verification/queue") }

    static func vote(_ id: UUID, _ decision: String, reason: String?) async throws -> VoteResult {
        try await client.post(
            "/v1/community-verification/\(id.path)/vote", body: VoteRequest(decision: decision, reason: reason))
    }

    // MARK: Messages

    static func askToMessage(_ member: UUID, about post: UUID?) async throws {
        let _: ConsentResponse = try await client.post(
            "/v1/messages/request-consent", body: ConsentRequest(toUserId: member, postId: post))
    }

    static func messageRequests() async throws -> [IncomingRequest] { try await client.get("/v1/messages/requests") }

    static func accept(_ request: UUID) async throws -> Conversation {
        try await client.post("/v1/messages/consent/\(request.path)/accept")
    }

    static func decline(_ request: UUID) async throws {
        try await client.run("POST", "/v1/messages/consent/\(request.path)/decline")
    }

    static func conversations() async throws -> [Conversation] {
        try await client.get("/v1/messages/conversations")
    }

    static func conversation(_ id: UUID, page: Int = 1) async throws -> ConversationDetail {
        try await client.get("/v1/messages/conversations/\(id.path)", query: ["page": String(page)])
    }

    static func send(_ text: String, to conversation: UUID) async throws -> ChatMessage {
        try await client.post("/v1/messages/conversations/\(conversation.path)", body: TextBody(body: text))
    }

    // MARK: Members

    static func myProfile() async throws -> MyProfile { try await client.get("/v1/users/me") }

    static func updateProfile(_ update: ProfileUpdate) async throws -> MyProfile {
        try await client.patch("/v1/users/me", body: update)
    }

    static func updatePrivacy(_ privacy: PrivacySettings) async throws -> PrivacySettings {
        try await client.patch("/v1/users/me/privacy", body: privacy)
    }

    static func addSkill(_ skill: String) async throws -> SkillResponse {
        try await client.post("/v1/users/me/skills", body: SkillRequest(skill: skill))
    }

    static func deleteAccount() async throws { try await client.run("DELETE", "/v1/users/me") }

    static func member(_ id: UUID) async throws -> PublicProfile { try await client.get("/v1/users/\(id.path)") }

    static func block(_ id: UUID) async throws { try await client.run("POST", "/v1/users/\(id.path)/block") }

    static func unblock(_ id: UUID) async throws { try await client.run("DELETE", "/v1/users/\(id.path)/block") }

    static func blockedMembers() async throws -> [BlockedMember] { try await client.get("/v1/users/me/blocked") }

    static func report(_ report: ReportRequest) async throws {
        let _: ReportResponse = try await client.post("/v1/reports", body: report)
    }

    /// Uploads a JPEG and makes it the member's profile photo.
    static func setProfilePhoto(_ jpeg: Data) async throws -> MyProfile {
        let ticket: UploadTicket = try await client.post(
            "/v1/uploads/profile-photo",
            body: UploadRequest(fileName: "photo.jpg", contentType: "image/jpeg", sizeBytes: jpeg.count))
        try await client.upload(jpeg, contentType: "image/jpeg", to: ticket.uploadUrl)
        return try await updateProfile(ProfileUpdate(avatarUrl: ticket.publicUrl))
    }

    // MARK: Cases

    static func cases() async throws -> [HelpCase] {
        let page: CasePage = try await client.get("/v1/cases", query: ["per_page": "50"])
        return page.items
    }

    static func helpCase(_ id: UUID) async throws -> HelpCase { try await client.get("/v1/cases/\(id.path)") }

    static func caseNotes(_ id: UUID) async throws -> [CaseNote] {
        try await client.get("/v1/cases/\(id.path)/notes")
    }

    static func addCaseNote(_ id: UUID, _ text: String) async throws -> CaseNote {
        try await client.post("/v1/cases/\(id.path)/notes", body: TextBody(body: text))
    }

    static func closeCase(_ id: UUID, remarks: String, resolution: String) async throws {
        let _: CaseClosure = try await client.post(
            "/v1/cases/\(id.path)/close",
            body: CloseCaseRequest(closureRemarks: remarks, resolutionType: resolution))
    }

    static func reopenCase(_ id: UUID) async throws -> HelpCase {
        try await client.post("/v1/cases/\(id.path)/reopen")
    }

    // MARK: Notifications

    static func registerDevice(_ device: DeviceTokenRequest) async throws {
        try await client.run("POST", "/v1/push/ios-devices", body: device)
    }

    static func removeDevice(_ device: DeviceTokenRequest) async throws {
        try await client.run("DELETE", "/v1/push/ios-devices", body: device)
    }

    // MARK: Announcements

    static func announcements(page: Int = 1, signedIn: Bool) async throws -> AnnouncementPage {
        try await client.get("/v1/announcements", query: ["page": String(page)], signedIn: signedIn)
    }

    static func unreadAnnouncements() async throws -> Int {
        let count: UnreadCount = try await client.get("/v1/announcements/unread")
        return count.unread
    }

    static func sawAnnouncements(through: String) async throws {
        try await client.run("POST", "/v1/announcements/seen", body: SeenThrough(through: through))
    }
}

extension UUID {
    /// The API writes ids in lower case.
    var path: String { uuidString.lowercased() }
}
