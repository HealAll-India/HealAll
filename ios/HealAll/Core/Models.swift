import Foundation

// Wire models for the HealAll API (backend/app/schemas). Property names are the
// API's snake_case names in camelCase; categories, urgencies and statuses stay
// strings so a value added on the server never breaks decoding.

struct UserInfo: Codable, Equatable, Identifiable {
    let id: UUID
    var name: String
    var email: String
    var phone: String
    var city: String
    var ageRange: String
    var roles: [String]
    var verificationLevel: Int
    var avatarUrl: String?

    var isVerified: Bool { verificationLevel >= 1 }
}

struct TokenResponse: Decodable {
    let accessToken: String
    let user: UserInfo
}

struct SignupRequest: Encodable {
    var name: String
    var phone: String
    var email: String
    var city: String
    var ageRange: String
    var inviteCode: String
    var roles: [String]
}

struct SignupResponse: Decodable { let message: String }

struct SignupMode: Decodable {
    let inviteRequired: Bool
    /// Set when joining without a code also needs the website's bot check.
    let botCheckSiteKey: String?
}

struct VerifyOTPResponse: Decodable {
    let verified: Bool
    let message: String
    let accessToken: String?
    let user: UserInfo?
}

struct CodeRequest: Encodable { let phoneOrEmail: String }

struct CodeLogin: Encodable {
    let phoneOrEmail: String
    let otpCode: String
}

struct MessageOnly: Decodable { let message: String }

// MARK: Posts

struct Author: Decodable, Equatable, Hashable, Identifiable {
    let id: UUID
    let name: String
    let verificationLevel: Int
}

struct PostSummary: Decodable, Identifiable, Equatable {
    let id: UUID
    let title: String
    let description: String
    let category: String
    let urgency: String
    let city: String
    /// Missing on a server from before societies, like the fields below.
    let society: String?
    let forSomeoneElse: Bool?
    let status: String
    let author: Author
    let createdAt: Date

    var place: String { Format.place(society: society, city: city) }
}

/// Societies on open requests in a city, busiest first.
struct SocietyList: Decodable {
    struct Item: Decodable, Equatable, Hashable {
        let name: String
        let count: Int
    }

    let items: [Item]
}

struct FeedPage: Decodable {
    let items: [PostSummary]
    let page: Int
    let total: Int
    let hasNext: Bool
}

struct PostDetail: Decodable, Identifiable, Equatable {
    let id: UUID
    let title: String
    let description: String
    let category: String
    let urgency: String
    let city: String
    let address: String?
    let pincode: String?
    let society: String?
    let forSomeoneElse: Bool?
    /// Who it's for. The server sends it to the author only.
    let onBehalfOf: String?
    let latitude: Double?
    let longitude: Double?
    let locationPrecision: String?
    let status: String
    let author: Author
    let createdAt: Date

    /// Live posts take comments, offers of help and reports.
    var isOpen: Bool { status == "active" || status == "resolved" }
    var isEditable: Bool { status == "draft" || status == "needs_info" }
    var showsExactLocation: Bool { locationPrecision != "area" }
    var place: String { Format.place(society: society, city: city) }
}

struct PostDraft: Encodable, Equatable {
    var title = ""
    var description = ""
    var category = "emotional_support"
    var urgency = "normal"
    var city = ""
    var address = ""
    var pincode = ""
    var society: String?
    /// Nil when asking for yourself. Otherwise the consent has to be true.
    var onBehalfOf: String?
    var onBehalfConsent = false
    var latitude: Double?
    var longitude: Double?
    var contactPrefs = ["comments": true, "dm_with_consent": true]

    /// False when the server saved it without the society or who it's for: one
    /// from before those answers drops them without saying so.
    func isWhole(in saved: PostDetail) -> Bool {
        let lostSociety = society?.contains(where: \.isLetter) == true && saved.society == nil
        let lostWho = onBehalfOf != nil && saved.forSomeoneElse != true
        return !lostSociety && !lostWho
    }
}

struct PostUpdate: Encodable {
    var title: String
    var description: String
    var category: String
    var urgency: String
    var address: String
    var pincode: String
}

struct Comment: Decodable, Identifiable, Equatable {
    let id: UUID
    let author: Author
    let body: String
    let createdAt: Date
}

struct TextBody: Encodable { let body: String }

// MARK: Community verification

struct VoteSummary: Decodable, Equatable {
    let approve: Int
    let threshold: Int
}

struct VoteItem: Decodable, Identifiable, Equatable {
    let postId: UUID
    let title: String
    let description: String
    let category: String
    let urgency: String
    let city: String
    let society: String?
    let forSomeoneElse: Bool?
    let author: Author
    let submittedAt: Date
    let votes: VoteSummary

    var id: UUID { postId }
}

struct VoteQueue: Decodable {
    let items: [VoteItem]
    let total: Int
    let threshold: Int
}

struct VoteRequest: Encodable {
    let decision: String
    let reason: String?
}

struct VoteResult: Decodable {
    let votes: VoteSummary
    let promotedToActive: Bool
}

// MARK: Messages

struct MemberRef: Decodable, Equatable, Hashable, Identifiable {
    let id: UUID
    let name: String
    let avatarUrl: String?
}

struct IncomingRequest: Decodable, Identifiable, Equatable {
    let id: UUID
    let fromMember: MemberRef
    let postId: UUID?
    let postTitle: String?
    /// The sender wrote that request: they want to talk about it, not to help with it.
    let sentByAuthor: Bool?
    let createdAt: Date
}

struct LastMessage: Decodable, Equatable {
    let body: String
    let senderId: UUID
    let createdAt: Date
}

struct Conversation: Decodable, Identifiable, Equatable {
    let id: UUID
    let createdAt: Date
    let otherMember: MemberRef?
    let lastMessage: LastMessage?
    let blocked: Bool?
}

struct ChatMessage: Decodable, Identifiable, Equatable {
    let id: UUID
    let senderId: UUID
    let body: String
    let createdAt: Date
}

struct ConversationDetail: Decodable {
    let conversation: Conversation
    let messages: [ChatMessage]
    let hasMore: Bool?
}

struct ConsentRequest: Encodable {
    let toUserId: UUID
    let postId: UUID?
}

struct ConsentResponse: Decodable { let status: String }

// MARK: Profiles

struct PrivacySettings: Codable, Equatable {
    var showEmail: Bool
    var showPhone: Bool
    var showFullCity: Bool
}

struct MyProfile: Decodable, Equatable {
    let id: UUID
    let name: String
    let email: String
    let phone: String
    let city: String
    let ageRange: String
    let bio: String?
    let avatarUrl: String?
    let roles: [String]
    let verificationLevel: Int
    let skills: [String]
    let privacySettings: PrivacySettings
}

struct ProfileUpdate: Encodable {
    var name: String?
    var city: String?
    var bio: String?
    var avatarUrl: String?
}

struct PublicProfile: Decodable, Equatable {
    let id: UUID
    let name: String
    let city: String?
    let bio: String?
    let avatarUrl: String?
    let verificationLevel: Int
    let skills: [String]
}

struct SkillRequest: Encodable { let skill: String }
struct SkillResponse: Decodable { let skill: String }

struct BlockedMember: Decodable, Identifiable, Equatable {
    let id: UUID
    let blockedUserId: UUID
}

struct ReportRequest: Encodable {
    let targetType: String
    let targetId: UUID
    let reason: String
    let description: String?
}

struct ReportResponse: Decodable { let status: String }

struct UploadRequest: Encodable {
    let fileName: String
    let contentType: String
    let sizeBytes: Int
}

struct UploadTicket: Decodable {
    let uploadUrl: URL
    let publicUrl: String?
}

// MARK: Cases

struct CasePost: Decodable, Equatable {
    let id: UUID
    let title: String
    let category: String
    let urgency: String
    let city: String
    let authorId: UUID
}

struct HelpCase: Decodable, Identifiable, Equatable {
    let id: UUID
    let post: CasePost
    let owner: Author?
    let status: String
    let helperCount: Int
    /// For the person who asked for help: how many are waiting for their yes.
    let waitingCount: Int?
    let updatedAt: Date

    var isClosed: Bool { status == "closed" }
    var isAnyoneWaiting: Bool { (waitingCount ?? 0) > 0 }
}

struct CasePage: Decodable { let items: [HelpCase] }

struct CaseNote: Decodable, Identifiable, Equatable {
    let id: UUID
    let author: Author
    let body: String
    let createdAt: Date
}

struct CloseCaseRequest: Encodable {
    let closureRemarks: String
    let resolutionType: String
    let impactConsent = false
}

struct CaseClosure: Decodable { let id: UUID }

// MARK: Push

struct DeviceTokenRequest: Encodable {
    let token: String
    let environment: String
}

// MARK: Announcements

struct Announcement: Decodable, Identifiable, Equatable {
    let id: UUID
    let title: String
    let body: String
    let pinned: Bool
    let createdAt: Date
    let editedAt: Date?
    let isNew: Bool
}

struct AnnouncementPage: Decodable {
    let items: [Announcement]
    let hasNext: Bool
    /// Kept as the server wrote it, because it is sent back to say what was
    /// seen and a `Date` would lose its last digits.
    let latestAt: String?
}

struct UnreadCount: Decodable { let unread: Int }

struct SeenThrough: Encodable { let through: String }
