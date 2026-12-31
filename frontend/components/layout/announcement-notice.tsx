"use client";

import Link from "next/link";
import { Megaphone, X } from "lucide-react";

import type { LatestAnnouncement } from "@/lib/api/public";

import { useAnnouncementNotice } from "./use-announcement-notice";

interface Props {
  /** Null for visitors. */
  token: string | null;
  /** The member's unread count, also shown on the megaphone. */
  unread: number | null;
  hidden: boolean;
  /** What the server put in the page for visitors. */
  first?: LatestAnnouncement | null;
}

/**
 * One line under the top bar about the newest unseen announcement. It is part
 * of the page, so it covers nothing and scrolls away with it.
 */
export function AnnouncementNotice({ token, unread, hidden, first = null }: Props) {
  const { news, dismiss } = useAnnouncementNotice(token, unread, first);
  if (!news || hidden) return null;
  const more = (unread ?? 1) - 1;

  function handleDismiss() {
    void dismiss();
    // The button is about to go: keep the keyboard's place at the page below it.
    document.getElementById("main-content")?.focus({ preventScroll: true });
  }

  return (
    <section className="news-notice" aria-label="New announcement">
      <div className="news-notice__inner">
        <Link href="/announcements" className="news-notice__link">
          <Megaphone size={20} aria-hidden="true" className="news-notice__icon" />
          <span className="news-notice__text">
            <span className="news-notice__from">News from HealAll{more > 0 ? `, and ${more} more` : ""}</span>
            <span className="news-notice__title">{news.title}</span>
          </span>
          <span className="news-notice__read">Read</span>
        </Link>
        <button type="button" className="icon-btn news-notice__close" onClick={handleDismiss} aria-label="Dismiss announcement">
          <X size={20} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
