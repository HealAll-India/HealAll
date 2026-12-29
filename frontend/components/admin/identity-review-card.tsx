"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CircleAlert, CircleCheck, CircleX, Clock, Eye } from "lucide-react";

import { ApiError } from "@/lib/api/client";
import {
  decideIdentity,
  ID_LABEL,
  type IdentityQueueItem,
  openIdentityPicture,
  type RejectReason,
} from "@/lib/api/identity";
import { relativeTime } from "@/lib/format";

const REASONS: Record<RejectReason, string> = {
  name_mismatch: "Name doesn't match",
  unreadable: "Can't read it",
  number_visible: "ID number is visible",
  aadhaar_not_allowed: "It's an Aadhaar",
  under_18: "Doesn't show they are 18 or over",
  not_accepted: "Not an ID we accept, or looks altered",
  file_expired: "The picture has expired",
};

interface Props {
  item: IdentityQueueItem;
  token: string;
  onDecided: (message: string) => void;
}

/** One ID to review. The picture is drawn, never linked, and goes with the card. */
export function IdentityReviewCard({ item, token, onDecided }: Props) {
  const titleId = useId();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [picture, setPicture] = useState<ImageBitmap | null>(null);
  const [reason, setReason] = useState<RejectReason | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!picture || !canvas) return;
    canvas.width = picture.width;
    canvas.height = picture.height;
    canvas.getContext("2d")?.drawImage(picture, 0, 0);
  }, [picture]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That didn't go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const decide = (rejectWith: RejectReason | null) =>
    run(async () => {
      await decideIdentity(token, item.check_id, rejectWith);
      onDecided(`${item.member_name}: ${rejectWith ? "rejected" : "verified"}. The picture is deleted.`);
    });

  return (
    <article className="queue-card" aria-labelledby={titleId} aria-busy={busy}>
      <header className="queue-card__head">
        <h2 id={titleId} className="queue-card__title">
          {item.member_name}
        </h2>
        <div className="meta-row">
          <span className="meta-row__item">{ID_LABEL[item.id_type]}</span>
          <span className="meta-row__item">
            <Clock size={15} aria-hidden="true" />
            <span className="sr-only">Sent </span>
            {relativeTime(item.submitted_at)}
          </span>
        </div>
      </header>

      {picture ? (
        <canvas
          ref={canvasRef}
          className="idv-review__picture"
          role="img"
          aria-label={`${ID_LABEL[item.id_type]} sent by ${item.member_name}`}
        />
      ) : (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => void run(async () => setPicture(await createImageBitmap(await openIdentityPicture(item.check_id))))}
        >
          <Eye size={18} aria-hidden="true" />
          Open the picture
        </button>
      )}
      {picture ? (
        <p className="queue-card__hint">
          Check that the name matches <strong>{item.member_name}</strong>, that they are 18 or over, and that the ID
          number is covered.
        </p>
      ) : null}
      {error ? (
        <div className="notice notice--error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      <div className="queue-card__decide">
        <label>
          Reason, if you reject it
          <select value={reason} onChange={(e) => setReason(e.target.value as RejectReason | "")}>
            <option value="">Choose a reason</option>
            {Object.entries(REASONS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="queue-card__actions">
          <button type="button" disabled={busy || !picture || reason !== ""} onClick={() => void decide(null)}>
            <CircleCheck size={18} aria-hidden="true" />
            Verify
          </button>
          <button
            type="button"
            className="danger"
            disabled={busy || reason === ""}
            onClick={() => {
              if (reason) void decide(reason);
            }}
          >
            <CircleX size={18} aria-hidden="true" />
            Reject
          </button>
        </div>
        <p className="queue-card__hint">The picture is deleted either way.</p>
      </div>
    </article>
  );
}
