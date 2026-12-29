import { apiGet, apiPut } from "@/lib/api/client";
import type { PublicSignupMode, SignupModeResponse } from "@/lib/types/api";

/** What the sign-up form needs; no sign-in required. */
export function getPublicSignupMode() {
  return apiGet<PublicSignupMode>("/v1/public/signup");
}

/** Admins only. */
export function getSignupMode(token: string) {
  return apiGet<SignupModeResponse>("/v1/admin/signup", { token });
}

/** Head admins only. */
export function setInviteRequired(token: string, inviteRequired: boolean) {
  return apiPut<SignupModeResponse>("/v1/admin/signup", { token, data: { invite_required: inviteRequired } });
}
