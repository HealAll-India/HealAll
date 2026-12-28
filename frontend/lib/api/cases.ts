import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api/client";
import type {
  CaseClosureResponse,
  CaseHelperDetail,
  CaseHelperResponse,
  CaseListResponse,
  CaseNoteResponse,
  CaseResponse,
  UUID
} from "@/lib/types/api";

export function listCases(token: string, page = 1, perPage = 20) {
  return apiGet<CaseListResponse>("/v1/cases", {
    token,
    query: { page, per_page: perPage }
  });
}

export function getCase(token: string, caseId: UUID) {
  return apiGet<CaseResponse>(`/v1/cases/${caseId}`, { token });
}

/** Changes nothing if someone other than `seenOwnerId` coordinates the case by now. */
export function updateCaseOwner(token: string, caseId: UUID, ownerId: UUID | null, seenOwnerId: UUID) {
  return apiPatch<CaseResponse>(`/v1/cases/${caseId}`, {
    token,
    data: { owner_id: ownerId, seen_owner_id: seenOwnerId }
  });
}

/** Who wants to help and who is helping. The author only. */
export function listCaseHelpers(token: string, caseId: UUID) {
  return apiGet<CaseHelperDetail[]>(`/v1/cases/${caseId}/helpers`, { token });
}

/** Accepting shares the exact address with them. The author only. */
export function acceptHelper(token: string, caseId: UUID, userId: UUID) {
  return apiPost<CaseHelperResponse>(`/v1/cases/${caseId}/helpers/${userId}/accept`, { token });
}

export function declineHelper(token: string, caseId: UUID, userId: UUID) {
  return apiPost<CaseHelperResponse>(`/v1/cases/${caseId}/helpers/${userId}/decline`, { token });
}

/** Asks to join. Nothing opens until the author accepts. */
export function offerHelp(token: string, caseId: UUID) {
  return apiPost<CaseHelperResponse>(`/v1/cases/${caseId}/helpers`, { token });
}

/** Takes back your own request, stops helping, or takes someone off the case. */
export function withdrawHelp(token: string, caseId: UUID, userId: UUID) {
  return apiDelete<CaseHelperResponse>(`/v1/cases/${caseId}/helpers/${userId}`, { token });
}

export function listCaseNotes(token: string, caseId: UUID) {
  return apiGet<CaseNoteResponse[]>(`/v1/cases/${caseId}/notes`, { token });
}

export function addCaseNote(
  token: string,
  caseId: UUID,
  payload: {
    body: string;
    support_type?: string;
    hours_contributed?: number;
    attachment_s3_key?: string;
  }
) {
  return apiPost<CaseNoteResponse>(`/v1/cases/${caseId}/notes`, { token, data: payload });
}

export function closeCase(
  token: string,
  caseId: UUID,
  payload: {
    closure_remarks: string;
    resolution_type: "resolved" | "stale" | "invalid" | "withdrawn";
    impact_story?: string;
    impact_consent: boolean;
    /** The time of the request to close on screen, or null. The API refuses staff if another is waiting by now. */
    closure_requested_at: string | null;
  }
) {
  return apiPost<CaseClosureResponse>(`/v1/cases/${caseId}/close`, { token, data: payload });
}

/** `requestedAt`: the time of the request to close on screen, or null. The API refuses if another is waiting by now. */
export function reopenCase(token: string, caseId: UUID, requestedAt: string | null) {
  return apiPost<CaseResponse>(`/v1/cases/${caseId}/reopen`, { token, data: { closure_requested_at: requestedAt } });
}
