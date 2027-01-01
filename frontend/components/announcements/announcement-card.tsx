"use client";

import { useId, useState } from "react";
import Image from "next/image";
import { Pencil, Pin, PinOff, Trash2 } from "lucide-react";

import { ANNOUNCEMENTS_PUBLIC } from "@/lib/data/announcements";
import { relativeTime } from "@/lib/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { Announcement } from "@/lib/types/api";
import { LinkedText } from "./linked-text";
import { ShareAnnouncement } from "./share-announcement";

interface Props {
  item: Announcement;
  /** Show the ways to share it straight away. */
  startSharing?: boolean;
  /** Given only to admins. */
  manage?: { onEdit: () => void; onPin: () => Promise<void>; onDelete: () => Promise<void> };
}

function fullDate(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short" });
}

export function AnnouncementCard({ item, startSharing, manage }: Props) {
  const titleId = useId();
  // The server doesn't know the reader's time zone, so times wait for the browser.
  const hydrated = useHydrated();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <article className={`news-card${item.is_new ? " news-card--new" : ""}`} aria-labelledby={titleId} aria-busy={busy}>
      <header className="news-card__head">
        <Image src="/heart-mark.png" alt="" width={36} height={36} className="news-card__mark" />
        <div className="news-card__from">
          <span className="news-card__team">HealAll team</span>
          <span className="news-card__when">
            {hydrated ? (
              <>
                <time dateTime={item.created_at} title={fullDate(item.created_at)}>{relativeTime(item.created_at)}</time>
                {item.edited_at ? <span title={fullDate(item.edited_at)}> · Edited</span> : null}
              </>
            ) : "\u00a0"}
          </span>
        </div>
        {item.is_new ? <span className="news-card__tag news-card__tag--new">New</span> : null}
        {item.pinned ? <span className="news-card__tag"><Pin size={14} aria-hidden="true" /> Pinned</span> : null}
      </header>
      <h2 id={titleId} className="news-card__title">{item.title}</h2>
      <p className="news-card__body"><LinkedText text={item.body} /></p>

      {ANNOUNCEMENTS_PUBLIC ? <ShareAnnouncement item={item} startOpen={startSharing} /> : null}

      {manage ? (
        <footer className="news-card__manage">
          {confirming ? (
            <>
              <span className="news-card__ask">Delete this for everyone?</span>
              <button type="button" className="danger btn-sm" disabled={busy} onClick={() => void run(manage.onDelete)}>
                Yes, delete
              </button>
              <button type="button" className="ghost btn-sm" disabled={busy} onClick={() => setConfirming(false)}>
                Keep it
              </button>
            </>
          ) : (
            <>
              <button type="button" className="ghost btn-sm" disabled={busy} onClick={manage.onEdit}>
                <Pencil size={16} aria-hidden="true" /> Edit
              </button>
              <button type="button" className="ghost btn-sm" disabled={busy} onClick={() => void run(manage.onPin)}>
                {item.pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}
                {item.pinned ? "Unpin" : "Pin"}
              </button>
              <button type="button" className="ghost btn-sm" disabled={busy} onClick={() => setConfirming(true)}>
                <Trash2 size={16} aria-hidden="true" /> Delete
              </button>
            </>
          )}
        </footer>
      ) : null}
    </article>
  );
}
