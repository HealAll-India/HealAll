import type { MetadataRoute } from "next";

import { getAnnouncements, getPublicFeed } from "@/lib/api/public";
import { announcementUrl } from "@/lib/announcement-share";
import { ANNOUNCEMENTS_LIVE, ANNOUNCEMENTS_PUBLIC } from "@/lib/data/announcements";
import { COMMUNITY_IS_OPEN } from "@/lib/data/community";

const SITE_URL = "https://healallindia.com";

// Soft cap on how many ACTIVE posts we walk into the sitemap. 250 covers
// 99% of the catalog at current scale; bump when the feed grows.
const MAX_POSTS = 250;
const PAGE_SIZE = 50;

// Regenerate sitemap once an hour. The post list itself is far slower-moving
// than the landing-page stats; an hour avoids hammering the backend while
// still surfacing fresh items quickly enough for search crawlers.
export const revalidate = 3600;

interface PostSitemapEntry {
  id: string;
  created_at: string;
}

async function collectActivePosts(): Promise<PostSitemapEntry[]> {
  const out: PostSitemapEntry[] = [];
  let page = 1;
  while (out.length < MAX_POSTS) {
    const res = await getPublicFeed({ page, per_page: PAGE_SIZE });
    if (!res || res.items.length === 0) break;
    for (const item of res.items) {
      // Defence-in-depth — public feed already filters to ACTIVE on the
      // backend, but a future relaxation there must not silently leak
      // non-active posts into the sitemap.
      if (item.status !== "active") continue;
      out.push({ id: item.id, created_at: item.created_at });
      if (out.length >= MAX_POSTS) break;
    }
    if (!res.has_next) break;
    page += 1;
  }
  return out;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // No "last changed" for these: we don't record it, and search engines stop
  // trusting a site's dates once they see one that isn't true.
  const staticEntries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, changeFrequency: "hourly", priority: 1.0 },
    { url: `${SITE_URL}/contributors`, changeFrequency: "weekly", priority: 0.6 },
    ...(COMMUNITY_IS_OPEN
      ? [{ url: `${SITE_URL}/community`, changeFrequency: "monthly" as const, priority: 0.6 }]
      : []),
    ...(ANNOUNCEMENTS_LIVE && ANNOUNCEMENTS_PUBLIC
      ? [{ url: `${SITE_URL}/announcements`, changeFrequency: "weekly" as const, priority: 0.6 }]
      : []),
    { url: `${SITE_URL}/install`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/changelog`, changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE_URL}/privacy-policy`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${SITE_URL}/terms`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${SITE_URL}/child-safety`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${SITE_URL}/delete-account`, changeFrequency: "monthly", priority: 0.2 },
    { url: `${SITE_URL}/signup`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE_URL}/login`, changeFrequency: "monthly", priority: 0.4 }
  ];

  const news = ANNOUNCEMENTS_LIVE && ANNOUNCEMENTS_PUBLIC ? await getAnnouncements() : null;
  const newsEntries: MetadataRoute.Sitemap = (news?.items ?? []).map((item) => ({
    url: announcementUrl(item.id),
    lastModified: new Date(item.edited_at ?? item.created_at),
    changeFrequency: "monthly",
    priority: 0.5
  }));

  // Fail open on backend hiccups — emitting just the static block is much
  // better than 500ing the sitemap fetch.
  let posts: PostSitemapEntry[] = [];
  try {
    posts = await collectActivePosts();
  } catch {
    posts = [];
  }

  const postEntries: MetadataRoute.Sitemap = posts.map((p) => ({
    url: `${SITE_URL}/posts/${encodeURIComponent(p.id)}`,
    lastModified: new Date(p.created_at),
    changeFrequency: "daily",
    priority: 0.8
  }));

  return [...staticEntries, ...newsEntries, ...postEntries];
}
