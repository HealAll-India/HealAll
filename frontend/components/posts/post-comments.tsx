"use client";

import { FormEvent, useState } from "react";
import { SendHorizontal } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { relativeTime } from "@/lib/format";
import type { CommentResponse } from "@/lib/types/api";

interface Props {
  /** `null` means the list failed to load; `[]` means there are none yet. */
  comments: CommentResponse[] | null;
  loading: boolean;
  onSubmit: (body: string) => Promise<boolean>;
}

/** Public comment thread: avatar, name, time and text, with a reply box under it. */
export function PostComments({ comments, loading, onSubmit }: Props) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    const ok = await onSubmit(text);
    setBusy(false);
    if (ok) setBody("");
  }

  const count = comments?.length ?? 0;

  return (
    <section className="card stack pd-comments" aria-labelledby="pd-comments-title">
      <h2 id="pd-comments-title" className="pd-section-title">
        Comments{count > 0 ? <span className="pd-count"> {count}</span> : null}
      </h2>

      {comments === null ? (
        <p className="notice notice--error">We couldn&apos;t load the comments. Pull down or refresh to try again.</p>
      ) : !loading && comments.length === 0 ? (
        <p className="pd-muted">No comments yet. Ask a question or share a lead.</p>
      ) : (
        <ul className="cthread pd-thread">
          {(comments ?? []).map((comment) => (
            <li className="ccomment" key={comment.id}>
              <Avatar name={comment.author.name} size="sm" />
              <div className="ccomment__body">
                <div className="ccomment__head">
                  {comment.author.name}
                  <time className="ccomment__time" dateTime={comment.created_at}>
                    {relativeTime(comment.created_at)}
                  </time>
                </div>
                <p className="ccomment__text">{comment.body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form className="pd-comment-form" onSubmit={handleSubmit}>
        <label htmlFor="pd-comment-input" className="sr-only">Write a public comment</label>
        <input
          id="pd-comment-input"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write a public comment…"
          maxLength={2000}
          autoComplete="off"
          enterKeyHint="send"
        />
        <button type="submit" className="icon-btn pd-comment-send" disabled={!body.trim() || busy} aria-label="Post comment">
          <SendHorizontal size={20} aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}
