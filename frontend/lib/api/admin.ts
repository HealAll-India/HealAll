import { apiGet, apiPost } from "@/lib/api/client";
import type {
  AdminStatsResponse,
  MembersListEmailResult,
  MembersListEmailSummary,
  Under18CloseResponse,
  Under18SummaryResponse,
  Under18WarnResponse,
  UsageAnalyticsResponse,
} from "@/lib/types/api";

export function getAdminStats(token: string) {
  return apiGet<AdminStatsResponse>("/v1/admin/stats", { token });
}

export function getUsageAnalytics(token: string) {
  return apiGet<UsageAnalyticsResponse>("/v1/admin/analytics", { token });
}

export function getUnder18Summary(token: string) {
  return apiGet<Under18SummaryResponse>("/v1/admin/under-18", { token });
}

export function warnUnder18(token: string) {
  return apiPost<Under18WarnResponse>("/v1/admin/under-18/warn", { token });
}

export function closeUnder18(token: string) {
  return apiPost<Under18CloseResponse>("/v1/admin/under-18/close", { token });
}

export function getMembersListEmail(token: string) {
  return apiGet<MembersListEmailSummary>("/v1/admin/members-list-email", { token });
}

/** Sends the next batch. Call again while members are left; nobody gets it twice. */
export function sendMembersListEmail(token: string) {
  return apiPost<MembersListEmailResult>("/v1/admin/members-list-email", { token });
}
