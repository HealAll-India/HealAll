import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AnnouncementsPage } from "@/components/announcements/announcements-page";
import { NewsVideos } from "@/components/videos/news-videos";
import { getAnnouncements } from "@/lib/api/public";
import { ANNOUNCEMENTS_LIVE, ANNOUNCEMENTS_PUBLIC } from "@/lib/data/announcements";
import { publicPage } from "@/lib/seo";

// The page comes with the news in it, at most about a minute old. The browser
// then asks the API, so a change or a deletion shows at once.
export const revalidate = 60;

export const metadata: Metadata = ANNOUNCEMENTS_LIVE
  ? {
      ...publicPage({ title: "Announcements · HealAll", description: "News from the HealAll team.", path: "/announcements" }),
      ...(ANNOUNCEMENTS_PUBLIC ? {} : { robots: { index: false } }),
    }
  : {};

export default async function Page() {
  if (!ANNOUNCEMENTS_LIVE) notFound();
  return <AnnouncementsPage first={ANNOUNCEMENTS_PUBLIC ? await getAnnouncements() : null} videos={<NewsVideos />} />;
}
