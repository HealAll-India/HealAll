import { ApiError, apiDelete, apiGet, apiPost } from "@/lib/api/client";
import { CONSENT_VERSION } from "@/lib/identity/consent";
import { useAuthStore } from "@/lib/stores/auth-store";

export type OtherIdType = "driving_licence" | "voter_id" | "passport" | "pan";
export type IdType = OtherIdType | "aadhaar";
export type RejectReason =
  | "name_mismatch"
  | "unreadable"
  | "number_visible"
  | "aadhaar_not_allowed"
  | "under_18"
  | "not_accepted"
  | "file_expired";

export const ID_LABEL: Record<IdType, string> = {
  aadhaar: "Aadhaar",
  driving_licence: "Driving licence",
  voter_id: "Voter ID",
  passport: "Passport",
  pan: "PAN card",
};

export interface IdentityCheck {
  id_type: IdType;
  status: "pending" | "approved" | "rejected";
  last4: string | null;
  reject_reason: RejectReason | null;
  consented_at: string;
  decided_at: string | null;
}

export interface IdentityStatus {
  enabled: boolean;
  aadhaar_available: boolean;
  consent_version: string;
  verification_level: number;
  check: IdentityCheck | null;
}

export interface IdentityQueueItem {
  check_id: string;
  member_id: string;
  member_name: string;
  id_type: IdType;
  submitted_at: string;
}

const consent = { consent: true, consent_version: CONSENT_VERSION };

/** Null when this API doesn't have ID checks at all. */
export async function getIdentityStatus(token: string): Promise<IdentityStatus | null> {
  try {
    return await apiGet<IdentityStatus>("/v1/identity", { token });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export function verifyAadhaarQr(token: string, qrData: string) {
  return apiPost<IdentityCheck>("/v1/identity/aadhaar", { token, data: { ...consent, qr_data: qrData } });
}

export function submitOtherId(token: string, idType: OtherIdType, imageBase64: string) {
  return apiPost<IdentityCheck>("/v1/identity/other-id", {
    token,
    data: { ...consent, id_type: idType, number_covered: true, image_base64: imageBase64 },
  });
}

export function withdrawIdentity(token: string) {
  return apiDelete<{ deleted_at: string }>("/v1/identity", { token });
}

export function getIdentityQueue(token: string) {
  return apiGet<{ items: IdentityQueueItem[]; total: number }>("/v1/admin/identity", { token });
}

export function decideIdentity(token: string, checkId: string, reason: RejectReason | null) {
  return apiPost<void>(`/v1/admin/identity/${checkId}/decision`, {
    token,
    data: { approve: reason === null, reason },
  });
}

/**
 * The picture itself, for a reviewer. Fetched here because `apiClient` reads
 * JSON only. The list request just before it keeps the session fresh.
 */
export async function openIdentityPicture(checkId: string): Promise<Blob> {
  const base = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000").replace(/\/$/, "");
  const token = useAuthStore.getState().accessToken;
  const response = await fetch(`${base}/v1/admin/identity/${checkId}/open`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    credentials: "include",
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new ApiError(body?.error?.message ?? "The picture can't be opened right now.", response.status);
  }
  return response.blob();
}
