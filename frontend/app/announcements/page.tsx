import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AnnouncementsPage } from "@/components/announcements/announcements-page";
import { ANNOUNCEMENTS_LIVE, ANNOUNCEMENTS_PUBLIC } from "@/lib/data/announcements";

export const metadata: Metadata = ANNOUNCEMENTS_LIVE
  ? {
      title: "Announcements · HealAll",
      description: "News from the HealAll team.",
      ...(ANNOUNCEMENTS_PUBLIC ? { alternates: { canonical: "/announcements" } } : { robots: { index: false } }),
    }
  : {};

export default function Page() {
  if (!ANNOUNCEMENTS_LIVE) notFound();
  return <AnnouncementsPage />;
}
