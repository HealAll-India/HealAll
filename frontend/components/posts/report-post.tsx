"use client";

import { FormEvent, useState } from "react";
import { Flag } from "lucide-react";

import { ApiError } from "@/lib/api/client";
import { createReport } from "@/lib/api/moderation";
import { reportReasons } from "@/lib/constants";
import type { ReportReason } from "@/lib/types/api";

/** Plain words for each report reason the API accepts. */
export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  spam: "Spam",
  harassment: "Harassment or bullying",
  fraud: "Scam or fraud",
  solicitation: "Asking for money or selling something",
  crisis: "Someone may be in danger",
  other: "Something else",
};

interface Props {
  token: string;
  postId: string;
}

/**
 * Quiet "Report this post" link that opens a short form. Kept collapsed so
 * the page leads with the request, not the report form.
 */
export function ReportPost({ token, postId }: Props) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>("other");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await createReport(token, {
        target_type: "post",
        target_id: postId,
        reason,
        description: description.trim() || undefined,
      });
      setDone(true);
      setDescription("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn't send your report. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <p className="notice notice--success pd-report__done" role="status">
        Thanks. A moderator will look at this post.
      </p>
    );
  }

  if (!open) {
    return (
      <button type="button" className="pd-report__toggle" onClick={() => setOpen(true)}>
        <Flag size={16} aria-hidden="true" /> Report this post
      </button>
    );
  }

  return (
    <section className="card stack pd-report" aria-labelledby="pd-report-title">
      <h2 id="pd-report-title" className="pd-section-title">Report this post</h2>
      {reason === "crisis" ? (
        <p className="notice notice--safety">
          If someone is in danger right now, call <strong>112</strong>. Moderators read reports, but they can&apos;t send help.
        </p>
      ) : null}
      <form className="stack" onSubmit={onSubmit}>
        <label>
          What&apos;s wrong?
          <select value={reason} onChange={(e) => setReason(e.target.value as ReportReason)}>
            {reportReasons.map((r) => (
              <option key={r} value={r}>{REPORT_REASON_LABEL[r]}</option>
            ))}
          </select>
        </label>
        <label>
          Anything else moderators should know? (optional)
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />
        </label>
        {error ? <p className="notice notice--error" role="alert">{error}</p> : null}
        <div className="row pd-report__actions">
          <button type="submit" className="btn-secondary" disabled={busy}>
            {busy ? "Sending…" : "Send report"}
          </button>
          <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
        </div>
      </form>
    </section>
  );
}
