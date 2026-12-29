"use client";

import { useEffect, useState } from "react";

import { countUnreadAnnouncements } from "@/lib/api/announcements";

/** Dispatched once the reader has seen the announcements: the page opened, or the notice was dismissed. */
export const ANNOUNCEMENTS_SEEN = "healall:announcements-seen";

/**
 * How many announcements this member hasn't seen, for the top bar badge.
 * Refetched on navigation, window focus and ANNOUNCEMENTS_SEEN; a failure
 * hides the badge.
 */
export function useAnnouncementCount(token: string | null, pathname: string): number | null {
  // Kept with the token it was fetched for, so another member's count never shows.
  const [result, setResult] = useState<{ token: string; count: number | null } | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    window.addEventListener("focus", bump);
    window.addEventListener(ANNOUNCEMENTS_SEEN, bump);
    return () => {
      window.removeEventListener("focus", bump);
      window.removeEventListener(ANNOUNCEMENTS_SEEN, bump);
    };
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    countUnreadAnnouncements(token)
      .then(({ unread }) => {
        if (active) setResult({ token, count: unread });
      })
      .catch(() => {
        if (active) setResult({ token, count: null });
      });
    return () => {
      active = false;
    };
  }, [token, pathname, tick]);

  if (!token || result?.token !== token) return null;
  return result.count;
}
