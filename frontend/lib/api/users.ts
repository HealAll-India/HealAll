import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api/client";
import { forgetMembers } from "@/lib/api/members";
import type {
  BlockedUserResponse,
  MyUserProfile,
  PrivacySettings,
  PublicUserProfile,
  UpdateProfilePayload,
  UUID
} from "@/lib/types/api";

/** Whatever this changes, the member list may show or hide it. */
async function thenForgetMembers<T>(change: Promise<T>): Promise<T> {
  const result = await change;
  forgetMembers();
  return result;
}

export function getMyProfile(token: string) {
  return apiGet<MyUserProfile>("/v1/users/me", { token });
}

export function updateMyProfile(token: string, payload: UpdateProfilePayload) {
  return thenForgetMembers(apiPatch<MyUserProfile>("/v1/users/me", { token, data: payload }));
}

export function getPublicProfile(token: string, userId: UUID) {
  return apiGet<PublicUserProfile>(`/v1/users/${userId}`, { token });
}

/** Adds an invite code to an account made without one, so its member can help on cases. */
export function addInvite(token: string, invite_code: string) {
  return apiPost<void>("/v1/users/me/invite", { token, data: { invite_code } });
}

export function addSkill(token: string, skill: string) {
  return thenForgetMembers(apiPost<{ id: UUID; skill: string }>("/v1/users/me/skills", {
    token,
    data: { skill }
  }));
}

export function removeSkill(token: string, skillId: UUID) {
  return thenForgetMembers(apiDelete<void>(`/v1/users/me/skills/${skillId}`, { token }));
}

export function updatePrivacy(token: string, payload: Partial<PrivacySettings>) {
  return thenForgetMembers(apiPatch<PrivacySettings>("/v1/users/me/privacy", { token, data: payload }));
}

export function blockUser(token: string, userId: UUID) {
  return thenForgetMembers(apiPost<{ message: string }>(`/v1/users/${userId}/block`, { token }));
}

export function unblockUser(token: string, userId: UUID) {
  return thenForgetMembers(apiDelete<void>(`/v1/users/${userId}/block`, { token }));
}

export function listBlockedUsers(token: string) {
  return apiGet<BlockedUserResponse[]>("/v1/users/me/blocked", { token });
}

/** Permanently delete the signed-in member's account and their data. */
export function deleteMyAccount(token: string) {
  return apiDelete<void>("/v1/users/me", { token });
}
