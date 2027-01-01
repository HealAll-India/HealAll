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
  PublicCommentResponse,
  PublicFeedResponse,
  PublicPostDetail
} from "@/lib/types/public";

const PUBLIC_API_BASE = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000"
).replace(/\/$/, "");

const REVALIDATE_SECONDS = 30;

async function publicGet<T>(path: string, revalidate = REVALIDATE_SECONDS): Promise<T | null> {
  try {
    const res = await fetch(`${PUBLIC_API_BASE}${path}`, {
      headers: { Accept: "application/json" },
      next: { revalidate }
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
  return publicGet<LandingStatsResponse>("/v1/public/stats");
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
  return publicGet<AnnouncementList>("/v1/announcements", 60);
}

/** The newest announcement, whatever is pinned above it. Null when there is none, or the API can't say. */
export async function getLatestAnnouncement(): Promise<LatestAnnouncement | null> {
  const list = await publicGet<AnnouncementList>("/v1/announcements", 300);
  const latest = newestAnnouncement(list?.items ?? []);
  return latest && { id: latest.id, title: latest.title, created_at: latest.created_at };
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

export function getPublicFeed(params: {
  page?: number;
  per_page?: number;
  city?: string;
  category?: string;
  urgency?: string;
} = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    qs.set(k, String(v));
  }
  const suffix = qs.toString();
  return publicGet<PublicFeedResponse>(
    `/v1/public/posts${suffix ? `?${suffix}` : ""}`
  );
}

export function getPublicPost(postId: string) {
  const safe = encodeURIComponent(postId);
  return publicGet<PublicPostDetail>(`/v1/public/posts/${safe}`);
}

/**
 * Fetch variant used by `generateMetadata` that distinguishes a confirmed
 * "not public" (404) from a transient backend failure. Without this the
 * metadata path would emit `noindex` on a network blip, telling crawlers
 * to deindex perfectly valid public posts.
 *
 * `status` is the backend HTTP status, or null when the fetch itself
 * threw (DNS / TCP / TLS / abort). Treat null as transient.
 */
export async function getPublicPostForMeta(
  postId: string
): Promise<{ post: PublicPostDetail | null; status: number | null }> {
  const safe = encodeURIComponent(postId);
  const url = `${PUBLIC_API_BASE}/v1/public/posts/${safe}`;
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      next: { revalidate: 30 }
    });
    if (!res.ok) {
      return { post: null, status: res.status };
    }
    return { post: (await res.json()) as PublicPostDetail, status: res.status };
  } catch {
    return { post: null, status: null };
  }
}

export function listPublicComments(postId: string) {
  const safe = encodeURIComponent(postId);
  return publicGet<PublicCommentResponse[]>(`/v1/public/posts/${safe}/comments`);
}
