"use client";

import { useId } from "react";
import { CircleAlert, CircleCheck, CircleX, Clock, MapPin, MessageCircleQuestion, Users } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { CategoryBadge, UrgencyBadge } from "@/components/ui/post-badges";
import { VerifiedBadge } from "@/components/ui/verified-badge";
import { placeLine, relativeTime } from "@/lib/format";
import type { VerificationQueueItem } from "@/lib/types/api";
import { onBehalfLabel } from "@/lib/ui/on-behalf-of";

/** The API refuses shorter notes (`VerificationActionRequest.remarks`). */
export const MIN_NOTE_LENGTH = 5;

export type QueueDecision = "verify" | "request-info" | "reject";

interface Props {
  item: VerificationQueueItem;
  note: string;
  onNoteChange: (value: string) => void;
  onDecide: (decision: QueueDecision) => void;
  acting: boolean;
  /** The signed-in reviewer wrote this request. They may only reject it. */
  mine?: boolean;
}

/** A submitted request with everything a verifier needs to decide on it. */
export function QueueCard({ item, note, onNoteChange, onDecide, acting, mine = false }: Props) {
  const titleId = useId();
  const noteId = useId();
  const hintId = useId();
  const ready = note.trim().length >= MIN_NOTE_LENGTH;
  // Never decide on a request nobody could read (an older API sends no text).
  const readable = Boolean(item.description?.trim());
  const disabled = acting || !ready || !readable;

  return (
    <article className="queue-card" aria-labelledby={titleId} aria-busy={acting}>
      <header className="queue-card__head">
        <div className="queue-card__badges">
          <CategoryBadge category={item.category} />
          <UrgencyBadge urgency={item.urgency} />
        </div>
        <h2 id={titleId} className="queue-card__title">
          {item.title}
        </h2>
        <div className="meta-row">
          <span className="meta-row__item">
            <MapPin size={15} aria-hidden="true" />
            {placeLine(item)}
          </span>
          <span className="meta-row__item">
            <Clock size={15} aria-hidden="true" />
            <span className="sr-only">Submitted </span>
            {relativeTime(item.submitted_at)}
          </span>
          {item.on_behalf_of ? (
            <span className="meta-row__item">
              <Users size={15} aria-hidden="true" />
              For: {onBehalfLabel(item.on_behalf_of).toLowerCase()}
            </span>
          ) : null}
        </div>
      </header>

      {readable ? (
        <p className="queue-card__body">{item.description}</p>
      ) : (
        <div className="notice notice--warning">
          <CircleAlert size={18} aria-hidden="true" />
          <p>The request text didn&apos;t come through, so decisions are off for this one. Refresh to try again.</p>
        </div>
      )}

      <div className="queue-card__author">
        <Avatar name={item.author.name} size="sm" />
        <span>
          Asked by <strong>{item.author.name}</strong>
        </span>
        <VerifiedBadge level={item.author.verification_level} />
      </div>

      <div className="queue-card__decide">
        <label htmlFor={noteId}>Note for the record</label>
        <textarea
          id={noteId}
          rows={2}
          maxLength={5000}
          value={note}
          aria-describedby={hintId}
          onChange={(e) => onNoteChange(e.target.value)}
        />
        <p id={hintId} className="queue-card__hint">
          Required for every decision, at least {MIN_NOTE_LENGTH} characters. It&apos;s saved with the decision.
        </p>
        {mine ? (
          <p className="queue-card__hint">
            This is your own request, so another reviewer has to verify it or ask for details. You can reject it to
            take it out of the queue.
          </p>
        ) : null}
        <div className="queue-card__actions">
          {mine ? null : (
            <>
              <button type="button" disabled={disabled} onClick={() => onDecide("verify")}>
                <CircleCheck size={18} aria-hidden="true" />
                Verify
              </button>
              <button type="button" className="secondary" disabled={disabled} onClick={() => onDecide("request-info")}>
                <MessageCircleQuestion size={18} aria-hidden="true" />
                Ask for more info
              </button>
            </>
          )}
          <button type="button" className="danger" disabled={disabled} onClick={() => onDecide("reject")}>
            <CircleX size={18} aria-hidden="true" />
            Reject
          </button>
        </div>
      </div>
    </article>
  );
}
