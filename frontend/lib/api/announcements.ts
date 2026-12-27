import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api/client";
import type { Announcement, AnnouncementList } from "@/lib/types/api";

export interface AnnouncementDraft {
  title: string;
  body: string;
  pinned: boolean;
}

/** Pinned first, then newest. The token is optional: the API decides whether visitors may read. */
export function listAnnouncements(token: string | null, page = 1) {
  return apiGet<AnnouncementList>("/v1/announcements", { token: token ?? undefined, query: { page } });
}

export function countUnreadAnnouncements(token: string) {
  return apiGet<{ unread: number }>("/v1/announcements/unread", { token });
}

/** `through` is the list's `latest_at`, sent back exactly as it came. */
export function markAnnouncementsSeen(token: string, through: string) {
  return apiPost<void>("/v1/announcements/seen", { token, data: { through } });
}

export function createAnnouncement(token: string, draft: AnnouncementDraft) {
  return apiPost<Announcement>("/v1/announcements", { token, data: draft });
}

export function updateAnnouncement(token: string, id: string, changes: Partial<AnnouncementDraft>) {
  return apiPatch<Announcement>(`/v1/announcements/${id}`, { token, data: changes });
}

export function deleteAnnouncement(token: string, id: string) {
  return apiDelete<void>(`/v1/announcements/${id}`, { token });
}
