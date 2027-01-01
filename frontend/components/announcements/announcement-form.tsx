"use client";

import { type FormEvent, useId, useState } from "react";
import { CircleAlert } from "lucide-react";

import type { AnnouncementDraft } from "@/lib/api/announcements";
import { ApiError } from "@/lib/api/client";
import { ANNOUNCEMENTS_PUBLIC } from "@/lib/data/announcements";
import type { Announcement } from "@/lib/types/api";

/** The API's limits (`CreateAnnouncementRequest`). */
const TITLE_MIN = 3;
const TITLE_MAX = 120;
const BODY_MAX = 5000;

interface Props {
  /** The one being edited; left out for a new one. */
  editing?: Announcement;
  onSave: (draft: AnnouncementDraft) => Promise<void>;
  onCancel: () => void;
}

/** Admins write or edit an announcement here. */
export function AnnouncementForm({ editing, onSave, onCancel }: Props) {
  const [title, setTitle] = useState(editing?.title ?? "");
  const [body, setBody] = useState(editing?.body ?? "");
  const [pinned, setPinned] = useState(editing?.pinned ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const headingId = useId();
  const hintId = useId();
  const ready = title.trim().length >= TITLE_MIN && body.trim().length > 0;
  const readers = ANNOUNCEMENTS_PUBLIC ? "Everyone who visits HealAll" : "Every member";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave({ title: title.trim(), body: body.trim(), pinned });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn't save that. Please try again.");
      setSaving(false);
    }
  }

  return (
    <form className="news-form" onSubmit={submit} aria-labelledby={headingId}>
      <h2 id={headingId} className="news-form__heading">{editing ? "Edit announcement" : "New announcement"}</h2>
      <label>
        Title
        <input value={title} maxLength={TITLE_MAX} autoFocus onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        Message
        <textarea
          value={body}
          rows={6}
          maxLength={BODY_MAX}
          aria-describedby={hintId}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      <p id={hintId} className="news-form__hint">
        {editing
          ? "Readers will see that it was edited. It won't show as new again."
          : `${readers} can read this as soon as you post it. Links that start with https:// can be tapped.`}
      </p>
      <label className="news-form__pin">
        <input type="checkbox" role="switch" className="switch" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
        Keep it at the top of the page
      </label>
      {error ? (
        <div className="notice notice--error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}
      <div className="news-form__actions">
        <button type="submit" disabled={!ready || saving}>
          {saving ? "Saving…" : editing ? "Save changes" : "Post announcement"}
        </button>
        <button type="button" className="ghost" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </form>
  );
}
