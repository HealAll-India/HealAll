import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { AnnouncementCard } from "@/components/announcements/announcement-card";
import { announcementUrl, excerpt } from "@/lib/announcement-share";
import { findAnnouncement } from "@/lib/api/public";
import { ANNOUNCEMENTS_LIVE, ANNOUNCEMENTS_PUBLIC } from "@/lib/data/announcements";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/** Links are for everyone, so there are none while announcements are for members only. */
async function find(params: RouteParams["params"]) {
  return ANNOUNCEMENTS_LIVE && ANNOUNCEMENTS_PUBLIC ? findAnnouncement((await params).id) : "gone";
}

export async function generateMetadata({ params }: RouteParams): Promise<Metadata> {
  const item = await find(params);
  if (item === "unknown") return { title: "Announcement · HealAll" };
  if (item === "gone") return { title: "Announcement not found · HealAll", robots: { index: false } };

  const description = excerpt(item.body, 160).replace(/\s+/g, " ") || "News from the HealAll team.";
  const url = announcementUrl(item.id);
  return {
    title: `${item.title} · HealAll`,
    description,
    alternates: { canonical: url },
    // The picture comes from ./opengraph-image.tsx.
    openGraph: { title: item.title, description, url, siteName: "HealAll", locale: "en_IN", type: "article" },
    twitter: { card: "summary_large_image", title: item.title, description },
  };
}

export default async function Page({ params }: RouteParams) {
  const item = await find(params);
  if (item === "gone") notFound();
  // Shows the site's "Try again" page.
  if (item === "unknown") throw new Error("Couldn't load the announcement");
  return (
    <main className="page news-page">
      <Link href="/announcements" className="pd-back-link">
        <ChevronLeft size={18} aria-hidden="true" /> All announcements
      </Link>
      <AnnouncementCard item={item} />
    </main>
  );
}
