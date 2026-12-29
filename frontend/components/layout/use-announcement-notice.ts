"use client";

import { useEffect, useState } from "react";

import { listAnnouncements, markAnnouncementsSeen } from "@/lib/api/announcements";
import type { LatestAnnouncement } from "@/lib/api/public";
import { newestAnnouncement } from "@/lib/data/announcements";

import { ANNOUNCEMENTS_SEEN } from "./use-announcement-count";

/** Visitors have no record of what they've seen, so older news isn't shown to them as new. */
const VISITOR_DAYS = 14;

/**
 * The announcement to put in the notice: the newest one this person hasn't seen.
 *
 * Members: the API remembers what they have seen, on every device, and
 * `unread` (the top bar's count) says when there is something to fetch.
 * Visitors: nothing is stored about them, so a dismissed notice stays away
 * until the site is loaded again.
 */
export function useAnnouncementNotice(token: string | null, unread: number | null) {
  const [news, setNews] = useState<LatestAnnouncement | null>(null);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    const close = () => setClosed(true);
    window.addEventListener(ANNOUNCEMENTS_SEEN, close);
    return () => window.removeEventListener(ANNOUNCEMENTS_SEEN, close);
  }, []);

  useEffect(() => {
    if (token && !unread) return;
    let active = true;
    const load = token
      ? listAnnouncements(token).then((list) => newestAnnouncement(list.items.filter((item) => item.is_new)))
      : latestForVisitors();
    load
      .then((latest) => {
        if (!active) return;
        setNews(latest);
        // Something unread for a member came after what they closed. A visitor's
        // news loads once, and may arrive after they opened the page about it.
        if (token) setClosed(false);
      })
      // No notice then: the megaphone still leads to the news.
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [token, unread]);

  /** Dismissing counts as seen, so a member's badge clears too. */
  async function dismiss() {
    setClosed(true);
    if (!token || !news) return;
    try {
      await markAnnouncementsSeen(token, news.created_at);
      window.dispatchEvent(new Event(ANNOUNCEMENTS_SEEN));
    } catch {
      // Not saved: it shows again next time.
    }
  }

  return { news: closed || (token && !unread) ? null : news, dismiss };
}

async function latestForVisitors(): Promise<LatestAnnouncement | null> {
  const response = await fetch("/latest-announcement");
  if (!response.ok) return null;
  const latest = (await response.json()) as LatestAnnouncement | null;
  const recent = latest && Date.now() - Date.parse(latest.created_at) < VISITOR_DAYS * 24 * 60 * 60 * 1000;
  return recent ? latest : null;
}
