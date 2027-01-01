export type UUID = string;

export type AgeRange = "13-17" | "18-24" | "25-34" | "35-44" | "45+";

export type UserRole =
  | "help_seeker"
  | "helper"
  | "case_verifier"
  | "case_owner"
  | "moderator"
  | "admin"
  | "head_admin";

export interface ApiErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export interface UserInfo {
  id: UUID;
  name: string;
  email: string;
  phone: string;
  city: string;
  age_range: string;
  roles: string[];
  verification_level: number;
  avatar_url: string | null;
  /** They joined without an invite code: they can look around and ask for help, no more. Missing on an older API. */
  needs_invite?: boolean;
}

export interface SignupRequest {
  name: string;
  phone: string;
  email: string;
  city: string;
  age_range: AgeRange;
  /** Left out when sign-up is open and the person has no code. */
  invite_code?: string;
  /** From the bot check; only needed without a code. */
  bot_check_token?: string;
  roles: Extract<UserRole, "help_seeker" | "helper">[];
}

export interface SignupResponse {
  id: UUID | null;
  name: string;
  verification_level: number;
  pending_verification: string[];
  message: string;
}

export interface VerifyOtpRequest {
  phone_or_email: string;
  otp_code: string;
}

export interface VerifyOtpResponse {
  verified: boolean;
  verification_level: number;
  message: string;
  // Present when user becomes fully verified — use for auto-login
  access_token?: string;
  token_type?: string;
  expires_in?: number;
  user?: UserInfo;
}

export interface ResendOtpRequest {
  phone_or_email: string;
}

export interface ResendOtpResponse {
  message: string;
}

export interface LoginRequest {
  phone_or_email: string;
  otp_code: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: UserInfo;
}

export interface PrivacySettings {
  show_email: boolean;
  show_phone: boolean;
  show_full_city: boolean;
  /** Whether the member list shows them. Missing from an API that has no list yet. */
  show_in_members?: boolean;
}

/** One person on the member list. */
export interface MemberCard {
  name: string;
  avatar_url: string | null;
  city: string | null;
  skills: string[];
  verification_level: number;
  /** The member's own word, a key of MEMBER_TAGS. */
  member_tag: string | null;
  is_you: boolean;
}

export interface MemberListPage {
  items: MemberCard[];
  next_cursor: string | null;
  /** Whether the member looking is on the list themselves. */
  you_are_listed: boolean;
  /** Filter choices, on the first page only. */
  cities: string[] | null;
  skills: string[] | null;
}

export interface MyUserProfile {
  id: UUID;
  name: string;
  email: string;
  phone: string;
  city: string;
  age_range: string;
  bio: string | null;
  avatar_url: string | null;
  roles: string[];
  verification_level: number;
  phone_verified: boolean;
  email_verified: boolean;
  is_active: boolean;
  /** They joined without an invite code, so they can look around and ask for help, no more. Missing on an older API. */
  needs_invite?: boolean;
  /** A key of MEMBER_TAGS. Missing from an API that has no tags yet. */
  member_tag?: string | null;
  /** Missing from an API older than WhatsApp sign-in. */
  whatsapp_linked?: boolean;
  whatsapp_phone?: string | null;
  skills: string[];
  privacy_settings: PrivacySettings;
}

export interface PublicUserProfile {
  id: UUID;
  name: string;
  city: string | null;
  age_range: string;
  bio: string | null;
  avatar_url: string | null;
  roles: string[];
  verification_level: number;
  skills: string[];
  email: string | null;
  phone: string | null;
}

export interface BlockedUserResponse {
  id: UUID;
  blocked_user_id: UUID;
  blocked_at: string;
}

export interface UpdateProfilePayload {
  name?: string;
  city?: string;
  age_range?: AgeRange;
  bio?: string;
  avatar_url?: string;
  member_tag?: string | null;
}

export interface AuthorInfo {
  id: UUID;
  name: string;
  verification_level: number;
  /** Null while ID checks are off, missing on an older API. */
  id_verified?: boolean | null;
}

export interface PostResponse {
  id: UUID;
  title: string;
  description: string;
  category: string;
  urgency: string;
  city: string;
  address?: string | null;
  pincode?: string | null;
  /** Housing society, for signed-in members only. Missing on an older API. */
  society?: string | null;
  for_someone_else?: boolean;
  /** Who it's for. Sent to the author only. */
  on_behalf_of?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  /** "area": no street address and the pin is rounded to about 1 km. */
  location_precision?: "exact" | "area";
  status: string;
  author: AuthorInfo;
  /** The case behind this post, on a single post that has one. */
  case?: PostCaseInfo | null;
  created_at: string;
  updated_at: string;
}

export interface PostCaseInfo {
  id: UUID;
  /** People can ask to join right now. */
  open: boolean;
  /** Your own request to join. Only "active" is on the case. */
  helper_status: "pending" | "active" | "declined" | "withdrawn" | null;
  /** After a no: when you can ask again. Null once you can. */
  ask_again_at: string | null;
  /** The exact address waits until your ID is verified, even once you're accepted. */
  needs_id?: boolean;
  /** You joined without an invite code, and need one before you can ask to join. */
  needs_invite?: boolean;
}

export interface PostSummary {
  id: UUID;
  title: string;
  description: string;
  category: string;
  urgency: string;
  city: string;
  pincode?: string | null;
  society?: string | null;
  for_someone_else?: boolean;
  status: string;
  author: AuthorInfo;
  created_at: string;
}

export interface SocietyOption {
  name: string;
  count: number;
}

export interface SocietyListResponse {
  items: SocietyOption[];
}

export interface FeedResponse {
  items: PostSummary[];
  page: number;
  per_page: number;
  total: number;
  has_next: boolean;
}

export type OnBehalfOf = "family" | "friend" | "child" | "other";

export interface CreatePostPayload {
  title: string;
  description: string;
  category:
    | "emotional_support"
    | "mentorship"
    | "skill_sharing"
    | "navigation"
    | "on_ground"
    | "urgent";
  urgency: "low" | "normal" | "high" | "critical";
  city: string;
  address: string;
  pincode: string;
  society?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  contact_prefs?: Record<string, boolean>;
  /** Null when asking for yourself. Otherwise the consent must be true. */
  on_behalf_of?: OnBehalfOf | null;
  on_behalf_consent?: boolean;
}

export interface UpdatePostPayload {
  title?: string;
  description?: string;
  category?: CreatePostPayload["category"];
  urgency?: CreatePostPayload["urgency"];
  contact_prefs?: Record<string, boolean>;
}

export interface CommentAuthor {
  id: UUID;
  name: string;
  verification_level: number;
}

export interface CommentResponse {
  id: UUID;
  post_id: UUID;
  author: CommentAuthor;
  body: string;
  created_at: string;
}

export interface CasePostInfo {
  id: UUID;
  title: string;
  category: string;
  urgency: string;
  city: string;
  author_id: UUID;
}

export interface CaseOwnerInfo {
  id: UUID;
  name: string;
  verification_level: number;
}

export interface CaseResponse {
  id: UUID;
  post: CasePostInfo;
  owner: CaseOwnerInfo | null;
  status: string;
  helper_count: number;
  /** Whether you are an active helper here. Missing from an API older than this field. */
  viewer_is_helper?: boolean;
  /** You asked to join and the author hasn't answered yet. */
  viewer_has_offered?: boolean;
  /** After a no: when you can ask to join again. */
  ask_again_at?: string | null;
  /** On a single case: you're helping, but the exact address waits until your ID is verified. */
  viewer_needs_id?: boolean;
  /** Only for the author: how many people are waiting for an answer. */
  waiting_count?: number;
  closure_requested_by: UUID | null;
  closure_requested_at: string | null;
  /** Why someone asked to close, while it waits. Only for who decides and who asked. */
  closure_request?: { remarks: string; resolution_type: string } | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CaseListResponse {
  items: CaseResponse[];
  page: number;
  per_page: number;
  total: number;
  has_next: boolean;
}

export interface CaseHelperResponse {
  id: UUID;
  case_id: UUID;
  user_id: UUID;
  status: string;
  offered_at: string;
  withdrawn_at: string | null;
}

/** Someone who wants to help, or is helping, as the author sees them. */
export interface CaseHelperDetail {
  member: { id: UUID; name: string; verification_level: number; id_verified?: boolean | null };
  status: "pending" | "active";
  offered_at: string;
  /** Missing on an older API, where everyone helping does. */
  sees_address?: boolean;
}

export interface CaseNoteResponse {
  id: UUID;
  case_id: UUID;
  author: CommentAuthor;
  body: string;
  support_type: string | null;
  hours_contributed: number | null;
  attachment_s3_key: string | null;
  created_at: string;
}

export interface CaseClosureResponse {
  id: UUID;
  case_id: UUID;
  closed_by: UUID;
  confirmed_by: UUID | null;
  resolution_type: string;
  remarks: string;
  impact_story: string | null;
  impact_consent: boolean;
  created_at: string;
}

export interface ConsentRequestResponse {
  id: UUID;
  from_user_id: UUID;
  to_user_id: UUID;
  post_id: UUID | null;
  status: string;
  responded_at: string | null;
  created_at: string;
}

/** The other participant, as the signed-in member sees them. */
/** A pending request from another member to message you (GET /v1/messages/requests). */
export interface IncomingRequest {
  id: UUID;
  from_member: { id: UUID; name: string; avatar_url: string | null; verification_level: number };
  post_id: UUID | null;
  /** Title of the request it is about, while that request is live. */
  post_title: string | null;
  /** They wrote that request: they want to talk about it, not to help with it. Missing on an older API. */
  sent_by_author?: boolean;
  created_at: string;
}

export interface ConversationMember {
  id: UUID;
  name: string;
  avatar_url: string | null;
}

/** The latest message, shortened for a list preview. */
export interface LastMessage {
  body: string;
  sender_id: UUID;
  created_at: string;
}

export interface ConversationResponse {
  id: UUID;
  consent_id: UUID;
  user_a: UUID;
  user_b: UUID;
  ended_at: string | null;
  created_at: string;
  other_member?: ConversationMember | null;
  /** Null with no messages yet, or across a block. */
  last_message?: LastMessage | null;
  /** Either member has blocked the other; the thread can't be opened. */
  blocked?: boolean;
}

export interface MessageResponse {
  id: UUID;
  conversation_id: UUID;
  sender_id: UUID;
  body: string;
  read_at: string | null;
  created_at: string;
}

/** Page 1 holds the newest messages; each page is in chronological order. */
export interface ConversationDetailResponse {
  conversation: ConversationResponse;
  messages: MessageResponse[];
  /** Whether an older page exists. */
  has_more?: boolean;
}

export interface VerificationQueueItem {
  post_id: UUID;
  title: string;
  /** Full request text. Optional until the backend that sends it is deployed. */
  description?: string;
  category: string;
  urgency: string;
  city: string;
  society?: string | null;
  on_behalf_of?: string | null;
  author: AuthorInfo;
  submitted_at: string;
}

export interface VerificationQueueResponse {
  items: VerificationQueueItem[];
  page: number;
  per_page: number;
  total: number;
  has_next: boolean;
}

export interface VerificationActionResponse {
  post_id: UUID;
  decision: string;
  new_status: string;
  remarks: string;
  case_id: UUID | null;
  actioned_at: string;
}

export type ReportTargetType = "post" | "comment" | "message" | "user";
export type ReportReason = "spam" | "harassment" | "fraud" | "solicitation" | "crisis" | "other";
export type ReportStatus = "pending" | "reviewing" | "resolved" | "dismissed";

export interface ReportResponse {
  id: UUID;
  reporter_id: UUID;
  target_type: string;
  target_id: UUID;
  reason: string;
  description: string | null;
  status: string;
  created_at: string;
}

export interface ReportListResponse {
  items: ReportResponse[];
  page: number;
  per_page: number;
  total: number;
  has_next: boolean;
}

export type ModerationActionType = "warn" | "restrict" | "suspend" | "ban" | "dismiss";

export interface ModerationActionResponse {
  id: UUID;
  report_id: UUID | null;
  target_user_id: UUID;
  acted_by: UUID;
  action: string;
  reason: string;
  duration_hours: number | null;
  expires_at: string | null;
  created_at: string;
}

export interface ModerationActionListResponse {
  items: ModerationActionResponse[];
  page: number;
  per_page: number;
  total: number;
  has_next: boolean;
}

export type TriageSeverity = "low" | "medium" | "high" | "urgent";

export interface TriageConfigResponse {
  enabled: boolean;
}

export interface TriageDecisionOut {
  decision: "accepted" | "overridden";
  final_severity: TriageSeverity;
  final_category: ReportReason;
  decided_by: UUID | null;
  decided_at: string;
}

export interface TriageSuggestion {
  id: UUID;
  report_id: UUID;
  provider: string;
  model: string;
  severity: TriageSeverity;
  category: ReportReason;
  summary: string;
  rationale: string;
  danger_flag: boolean;
  created_at: string;
  cached: boolean;
  decision: TriageDecisionOut | null;
}

export interface TriageResponse {
  state: "disabled" | "ok" | "no_suggestion";
  urgent: boolean;
  suggestion: TriageSuggestion | null;
  message: string | null;
}

export interface InviteCodeResponse {
  id: UUID;
  code: string;
  max_uses: number;
  use_count: number;
  expires_at: string;
  created_at: string;
  is_available: boolean;
}

export interface PublicSignupMode {
  invite_required: boolean;
  /** Cloudflare Turnstile site key, or null when no bot check is needed. */
  bot_check_site_key?: string | null;
}

/** The "Who can join" switch, as admins see it. */
export interface SignupModeResponse {
  invite_required: boolean;
  bot_check_on: boolean;
  changed_at: string | null;
  changed_by: string | null;
  joined_last_24h: number;
  daily_limit: number;
}

export interface GoogleSignupRequest {
  /** Left out when sign-up is open and the person has no code. */
  invite_code?: string;
  /** From the bot check; only needed without a code. */
  bot_check_token?: string;
  id_token: string;
  nonce?: string;
  phone: string;
  city: string;
  age_range: AgeRange;
  roles: Extract<UserRole, "help_seeker" | "helper">[];
}

export interface GoogleLoginRequest {
  id_token: string;
  nonce?: string;
}

export interface GoogleNonceResponse {
  nonce: string;
}

// Google signup and login both return the same shape as OTP token login
export type GoogleAuthResponse = TokenResponse;

export interface FeedFilters {
  city: string;
  /** Only ever set together with a city. */
  society: string;
  category: string;
  urgency: string;
  search: string;
}

export interface AdminStatsResponse {
  total_users: number;
  verified_users: number;
  suspended_users: number;
  active_posts: number;
  open_cases: number;
  pending_verifications: number;
  pending_reports: number;
}

/** One month's totals; `month` is its first day ("2026-12-01"). */
export interface MonthlyUsage {
  month: string;
  new_members: number;
  total_members: number;
  /** Null for months before active members were counted. */
  active_members: number | null;
  requests: number;
  offers: number;
  comments: number;
  messages: number;
  resolved: number;
  code_emails: number;
  code_emails_busiest_day: number;
}

/** Oldest month first; the last one is the current month, so it is partial. */
export interface UsageAnalyticsResponse {
  months: MonthlyUsage[];
  active_counted_from: string | null;
  database_bytes: number;
  photo_bytes: number;
  /** Absent until the API that counts visitors is live. */
  visitors_today?: number;
  visitors_all_time?: number;
  visitors_counted_from?: string | null;
}

/** Members whose account still says 13 to 17 (HealAll is 18+). Dates are IST. */
export interface Under18SummaryResponse {
  total: number;
  not_warned: number;
  waiting: number;
  due: number;
  staff: number;
  next_close_on: string | null;
}

export interface Under18WarnResponse {
  sent: number;
  failed: number;
  close_on: string;
}

export interface Under18CloseResponse {
  closed: number;
}

/** The email about the member list, before it's sent. Counts only, no addresses. */
export interface MembersListEmailSummary {
  subject: string;
  body: string;
  to_send: number;
  sent: number;
  /** Tried, but we can't tell if it arrived. Not tried again, so nobody gets it twice. */
  unsure: number;
  left_today: number;
  daily_limit: number;
  out_of_date: boolean;
}

/** How one batch went. */
export interface MembersListEmailResult {
  sent: number;
  refused: number;
  unclear: number;
  to_send: number;
  left_today: number;
}

/** News from the HealAll team. */
export interface Announcement {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  created_at: string;
  edited_at: string | null;
  is_new: boolean;
}

export interface AnnouncementList {
  items: Announcement[];
  page: number;
  per_page: number;
  total: number;
  has_next: boolean;
  /** When the newest one was posted, or null with none. */
  latest_at: string | null;
}
