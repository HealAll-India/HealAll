/**
 * Unauthenticated calls for the landing page and the visitor count.
 *
 * Uses raw `fetch` rather than `lib/api/client.ts` because:
 *   - the shared apiClient sends `credentials: "include"` (cookies); these
 *     endpoints are auth-free and including cookies trips CORS.
 *   - apiClient maps 401 to `auth:expired`; a transient hiccup on the
 *     public path must not log a real user out.
 *   - we want Next's `{ next: { revalidate } }` cache hints so the server
 *     component can de-dupe between requests within the 30-second window.
 */

import { newestAnnouncement } from "@/lib/data/announcements";
import type { Announcement, AnnouncementList } from "@/lib/types/api";
import type {
  LandingStatsResponse,
  PublicPostDetail
} from "@/lib/types/public";

const PUBLIC_API_BASE = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000"
).replace(/\/$/, "");

const REVALIDATE_SECONDS = 30;

/**
 * How long the site keeps the counts and the news. Every page shows some of
 * it, and each time we ask, the sleeping database wakes for five minutes. Its
 * free plan has 100 compute hours a month. Posting news doesn't wait for
 * this: see refreshNews.
 */
const KEEP_SECONDS = 3600;

/** Marks the site's copies of the news, so that /refresh-news can drop them. */
export const NEWS_TAG = "announcements";

async function publicGet<T>(path: string, revalidate = REVALIDATE_SECONDS, tags: string[] = []): Promise<T | null> {
  try {
    const res = await fetch(`${PUBLIC_API_BASE}${path}`, {
      headers: { Accept: "application/json" },
      next: { revalidate, tags }
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    // Backend down / network blip → render graceful empty state, never crash
    // the landing page.
    return null;
  }
}

export function getLandingStats() {
  return publicGet<LandingStatsResponse>("/v1/public/stats", KEEP_SECONDS);
}

/**
 * Add this browser to the visitor totals. Sends whether it was never counted
 * before, and nothing else: no cookies, no page address. Returns whether it
 * counted, and never throws, so nobody notices when it can't.
 */
export async function countVisit(first: boolean): Promise<boolean> {
  try {
    // No JSON body: that would make the browser ask permission first, a second request.
    const res = await fetch(`${PUBLIC_API_BASE}/v1/public/visits?first=${first}`, {
      method: "POST",
      credentials: "omit",
      referrerPolicy: "strict-origin",
      keepalive: true
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface LatestAnnouncement {
  id: string;
  title: string;
  created_at: string;
}

/** The first page of announcements, as visitors see it. Null when the API can't say. */
export function getAnnouncements(): Promise<AnnouncementList | null> {
  return publicGet<AnnouncementList>("/v1/announcements", KEEP_SECONDS, [NEWS_TAG]);
}

/** The newest announcement, whatever is pinned above it. Null when there is none, or the API can't say. */
export async function getLatestAnnouncement(): Promise<LatestAnnouncement | null> {
  const list = await publicGet<AnnouncementList>("/v1/announcements", KEEP_SECONDS, [NEWS_TAG]);
  const latest = newestAnnouncement(list?.items ?? []);
  return latest && { id: latest.id, title: latest.title, created_at: latest.created_at };
}

/** After an admin posts, edits or deletes: the site asks the API again for the next visitor. Never throws. */
export async function refreshNews(): Promise<void> {
  try {
    await fetch("/refresh-news", { method: "POST" });
  } catch {
    // Then visitors see the change within about an hour.
  }
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * The announcement a shared link points at: "gone" when the API's list
 * doesn't have it, "unknown" when the API can't say.
 *
 * The API only lists announcements, so this looks through the list. It is
 * never cached: a deleted one must not stay readable at its link.
 */
export async function findAnnouncement(id: string): Promise<Announcement | "gone" | "unknown"> {
  if (!UUID.test(id)) return "gone";
  for (let page = 1; ; page += 1) {
    const list = await publicGet<AnnouncementList>(`/v1/announcements?page=${page}&per_page=50`, 0);
    if (!list) return "unknown";
    const found = list.items.find((item) => item.id === id.toLowerCase());
    if (found) return found;
    if (!list.has_next) return "gone";
  }
}

/** A request as someone with its link sees it before signing in: no name, no comments. */
export function getPublicPost(postId: string) {
  const safe = encodeURIComponent(postId);
  return publicGet<PublicPostDetail>(`/v1/public/posts/${safe}`);
}
