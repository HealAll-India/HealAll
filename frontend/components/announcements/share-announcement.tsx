"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Download, GalleryVertical, Link2, Share2 } from "lucide-react";

import { WhatsAppIcon } from "@/components/community/whatsapp-icon";
import { announcementUrl, whatsAppShareLink } from "@/lib/announcement-share";
import type { Announcement } from "@/lib/types/api";

import { STORY_HEIGHT, STORY_WIDTH, drawStory } from "./story-picture";

interface Props {
  item: Announcement;
  /** Open from the start and in view: for the admin who has just posted it. */
  startOpen?: boolean;
}

/** Share button on an announcement, for everyone. */
export function ShareAnnouncement({ item, startOpen = false }: Props) {
  const [open, setOpen] = useState(startOpen);
  const panelId = useId();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (startOpen) box.current?.scrollIntoView?.({ block: "nearest" });
  }, [startOpen]);

  return (
    <div className="news-card__share" ref={box}>
      <button
        type="button"
        className="secondary"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
      >
        <Share2 size={18} aria-hidden="true" /> Share
      </button>
      {open ? <SharePanel id={panelId} item={item} /> : null}
    </div>
  );
}

/** Whether this browser can hand a picture to the device's own share list. */
function canSharePictures(): boolean {
  try {
    return navigator.canShare?.({ files: [new File(["x"], "x.png", { type: "image/png" })] }) ?? false;
  } catch {
    return false;
  }
}

/**
 * A website can't post a story itself. It can hand the picture to the device's
 * share list, where the person picks Instagram or WhatsApp and posts it, or
 * save the picture where there is no such list.
 */
function SharePanel({ id, item }: { id: string; item: Announcement }) {
  const { title, body } = item;
  const canvas = useRef<HTMLCanvasElement>(null);
  // Drawn before anyone taps: a browser opens its share list only straight after a tap.
  const [picture, setPicture] = useState<File | "drawing" | "failed">("drawing");
  const [canShare] = useState(canSharePictures);
  const [status, setStatus] = useState("");
  const ready = picture instanceof File;

  useEffect(() => {
    let active = true;
    if (!canvas.current) return;
    drawStory(canvas.current, { title, body })
      .then((file) => active && setPicture(file))
      .catch(() => active && setPicture("failed"));
    return () => {
      active = false;
    };
  }, [title, body]);

  async function postStory() {
    if (!ready) return;
    setStatus("");
    try {
      // The picture alone: with words or a link beside it, some apps drop the picture.
      await navigator.share({ files: [picture] });
    } catch (err) {
      // AbortError: they closed the list.
      if ((err as { name?: string } | null)?.name !== "AbortError") {
        setStatus("That didn't open. Save the picture and add it to your story yourself.");
      }
    }
  }

  function savePicture() {
    if (!ready) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(picture);
    link.download = picture.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    setStatus("Look for the picture in your downloads.");
  }

  async function copyLink() {
    const url = announcementUrl(item.id);
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Link copied.");
    } catch {
      setStatus(`Couldn't copy it. The link is ${url}`);
    }
  }

  return (
    <div id={id} className="news-share" role="group" aria-label="Share this announcement">
      <canvas
        ref={canvas}
        className="news-share__picture"
        width={STORY_WIDTH}
        height={STORY_HEIGHT}
        role="img"
        aria-label={`Story picture: ${title}`}
      />
      <div className="news-share__actions">
        <a href={whatsAppShareLink(item)} target="_blank" rel="noopener noreferrer" className="btn-ghost">
          <WhatsAppIcon size={20} /> Send on WhatsApp
        </a>
        {canShare ? (
          <button type="button" className="ghost" disabled={!ready} onClick={() => void postStory()}>
            <GalleryVertical size={18} aria-hidden="true" /> Post to a story
          </button>
        ) : null}
        <button type="button" className="ghost" disabled={!ready} onClick={savePicture}>
          <Download size={18} aria-hidden="true" /> Save picture
        </button>
        <button type="button" className="ghost" onClick={() => void copyLink()}>
          <Link2 size={18} aria-hidden="true" /> Copy link
        </button>
        <p className="news-share__hint">
          {picture === "failed"
            ? "We couldn't make the story picture here. The link still works."
            : canShare
              ? "For a story, pick Instagram or WhatsApp in the list that opens, then post it there."
              : "For a story, save the picture and add it in Instagram or WhatsApp on your phone."}
        </p>
        <p className="news-share__status" role="status">{status}</p>
      </div>
    </div>
  );
}
