"use client";

import Link from "next/link";
import { ShieldCheck, X } from "lucide-react";

import { ID_NOTICE } from "@/lib/data/id-notice";

import { useIdNotice } from "./use-id-notice";

interface Props {
  /** The member's unread announcements: those have the first claim on this spot. */
  unread: number | null;
  verificationLevel: number;
  pathname: string;
  hidden: boolean;
}

/** One line under the top bar for members whose ID isn't verified. Asking for help never depends on it. */
export function IdNotice({ unread, verificationLevel, pathname, hidden }: Props) {
  const { kind, close } = useIdNotice(unread, verificationLevel, pathname);
  if (!kind || hidden) return null;
  const words = ID_NOTICE[kind];

  function handleClose() {
    close();
    // The button is about to go: keep the keyboard's place at the page below it.
    document.getElementById("main-content")?.focus({ preventScroll: true });
  }

  return (
    <section className="news-notice" aria-label="ID check">
      <div className="news-notice__inner">
        <Link href="/verify-id" className="news-notice__link">
          <ShieldCheck size={20} aria-hidden="true" className="news-notice__icon" />
          <span className="news-notice__text">
            <span className="news-notice__from">{words.small}</span>
            <span className="news-notice__title">{words.title}</span>
          </span>
          <span className="news-notice__read">{words.action}</span>
        </Link>
        <button type="button" className="icon-btn news-notice__close" onClick={handleClose} aria-label="Close for now">
          <X size={20} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
