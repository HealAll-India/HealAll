import type { MetadataRoute } from "next";

import { getAnnouncements } from "@/lib/api/public";
import { announcementUrl } from "@/lib/announcement-share";
import { ANNOUNCEMENTS_LIVE, ANNOUNCEMENTS_PUBLIC } from "@/lib/data/announcements";
import { COMMUNITY_IS_OPEN } from "@/lib/data/community";

const SITE_URL = "https://healallindia.com";

// Once an hour is soon enough for a new announcement.
export const revalidate = 3600;

// Help requests stay out: search engines must not list them.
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

  return [...staticEntries, ...newsEntries];
}
