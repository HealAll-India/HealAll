"use client";

import { type Dispatch, FormEvent, type SetStateAction, useId, useState } from "react";
import { flushSync } from "react-dom";
import { CircleAlert, Lock } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { relativeTime } from "@/lib/format";
import type { CaseNoteResponse } from "@/lib/types/api";

/** The API's own limits (`AddCaseNoteRequest.body`). */
const MIN_LENGTH = 2;
const MAX_LENGTH = 4000;

interface Props {
  /** Newest first. `undefined` while they load, `null` if that failed, `[]` if there are none. */
  notes: CaseNoteResponse[] | null | undefined;
  /** The note being written. Kept by the page, so the words outlive the form if they lose the case. */
  body: string;
  onBody: Dispatch<SetStateAction<string>>;
  onAdd: (body: string) => Promise<boolean>;
  onRetry: () => void;
  retrying: boolean;
}

/** The case team's private log: write a note, then every note, newest first. */
export function CaseNotes({ notes, body, onBody, onAdd, onRetry, retrying }: Props) {
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const text = body.trim();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (text.length < MIN_LENGTH || busy) return;
    const from = document.activeElement as HTMLElement | null;
    setBusy(true);
    const ok = await onAdd(text);
    flushSync(() => setBusy(false));
    // Turning the button off took the focus. Back to it, to try again.
    if (!ok && document.activeElement === document.body) from?.focus();
    // Keeps what they went on typing while it was sent.
    if (ok) onBody((now) => (now.trim() === text ? "" : now));
  }

  return (
    <section className="card case-section" aria-labelledby="case-notes-title">
      <div>
        <h2 id="case-notes-title" tabIndex={-1} className="case-section__title">Notes</h2>
        <p className="case-section__hint">
          <Lock size={14} aria-hidden="true" /> Only the people on this case, the verifiers who checked it and HealAll admins can read these.
        </p>
      </div>

      <form className="case-note-form" onSubmit={submit}>
        <label htmlFor={inputId} className="sr-only">Add a note</label>
        <textarea
          id={inputId}
          rows={2}
          maxLength={MAX_LENGTH}
          value={body}
          onChange={(e) => onBody(e.target.value)}
          placeholder="What happened, and what's next?"
        />
        <button type="submit" className="secondary" disabled={text.length < MIN_LENGTH || busy}>
          {busy ? "Adding…" : "Add note"}
        </button>
      </form>

      {notes === undefined ? (
        <p className="case-section__hint" role="status">Loading the notes…</p>
      ) : notes === null ? (
        <div className="notice notice--error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <p>We couldn&apos;t load the notes.</p>
          <button type="button" className="ghost btn-sm" onClick={onRetry} disabled={retrying}>
            {retrying ? "Trying…" : "Try again"}
          </button>
        </div>
      ) : notes.length === 0 ? (
        <p className="case-section__hint">No notes yet. The first one helps everyone see where things stand.</p>
      ) : (
        <ul className="case-notes" aria-label="Notes, newest first">
          {notes.map((note) => (
            <li key={note.id} className="case-note">
              <Avatar name={note.author.name} size="sm" />
              <div className="case-note__main">
                <p className="case-note__head">
                  <strong>{note.author.name}</strong>
                  <time dateTime={note.created_at}>{relativeTime(note.created_at)}</time>
                </p>
                <p className="case-note__body">{note.body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
