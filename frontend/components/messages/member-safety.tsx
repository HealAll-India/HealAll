"use client";

import { FormEvent, useState } from "react";
import { Ban, EllipsisVertical, Flag } from "lucide-react";

import { REPORT_REASON_LABEL } from "@/components/posts/report-post";
import { ApiError } from "@/lib/api/client";
import { createReport } from "@/lib/api/moderation";
import { blockUser } from "@/lib/api/users";
import { reportReasons } from "@/lib/constants";
import type { ReportReason } from "@/lib/types/api";

interface Props {
  token: string;
  memberId: string;
  name: string;
  /** Called once the block has gone through, so the chat can close. */
  onBlocked: () => void;
}

type View = "closed" | "menu" | "report" | "block" | "reported";

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

/**
 * Report or block the other member of a chat. Google Play asks that apps with
 * one-to-one messaging let people block a member and report them in the app.
 */
export function MemberSafety({ token, memberId, name, onBlocked }: Props) {
  const [view, setView] = useState<View>("closed");
  const [reason, setReason] = useState<ReportReason>("harassment");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = name.split(/\s+/)[0] || name;

  function go(next: View) {
    setError(null);
    setView(next);
  }

  async function sendReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await createReport(token, {
        target_type: "user",
        target_id: memberId,
        reason,
        description: description.trim() || undefined,
      });
      setDescription("");
      setView("reported");
    } catch (err) {
      setError(errorText(err, "We couldn't send your report. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function block() {
    setBusy(true);
    setError(null);
    try {
      await blockUser(token, memberId);
      setView("closed");
      onBlocked();
    } catch (err) {
      setError(errorText(err, `We couldn't block ${first}. Try again.`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="icon-btn thread__more"
        aria-label={`Report or block ${name}`}
        aria-expanded={view !== "closed"}
        onClick={() => go(view === "closed" ? "menu" : "closed")}
      >
        <EllipsisVertical size={20} aria-hidden="true" />
      </button>

      {view === "closed" ? null : (
        <div className="thread__safety" role="region" aria-label={`Report or block ${name}`}>
          {view === "menu" ? (
            <div className="thread__safety-menu">
              <button type="button" className="ghost" onClick={() => go("report")}>
                <Flag size={16} aria-hidden="true" /> Report {first}
              </button>
              <button type="button" className="ghost thread__block-btn" onClick={() => go("block")}>
                <Ban size={16} aria-hidden="true" /> Block {first}
              </button>
            </div>
          ) : null}

          {view === "report" ? (
            <form className="stack" onSubmit={sendReport}>
              <p className="thread__safety-title">Report {name}</p>
              {reason === "crisis" ? (
                <p className="notice notice--safety">
                  If someone is in danger right now, call <strong>112</strong>. Moderators read reports, but they can&apos;t send help.
                </p>
              ) : null}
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
              <div className="row">
                <button type="submit" className="btn-secondary" disabled={busy}>
                  {busy ? "Sending…" : "Send report"}
                </button>
                <button type="button" className="btn-ghost" onClick={() => go("closed")}>Cancel</button>
              </div>
            </form>
          ) : null}

          {view === "reported" ? (
            <div className="stack">
              <p className="notice notice--success" role="status">Thanks. A moderator will look into this.</p>
              <div className="row">
                <button type="button" className="ghost thread__block-btn" onClick={() => go("block")}>
                  <Ban size={16} aria-hidden="true" /> Block {first} too
                </button>
                <button type="button" className="btn-ghost" onClick={() => go("closed")}>Close</button>
              </div>
            </div>
          ) : null}

          {view === "block" ? (
            <div className="stack">
              <p className="thread__safety-title">Block {name}?</p>
              <p className="thread__safety-hint">
                {first} won&apos;t be able to message you or offer you help, and this chat will close.
                If one of you is on the other&apos;s case, that ends too. You can unblock them later from your profile.
              </p>
              {error ? <p className="notice notice--error" role="alert">{error}</p> : null}
              <div className="row">
                <button type="button" className="danger" onClick={block} disabled={busy}>
                  {busy ? "Blocking…" : `Block ${first}`}
                </button>
                <button type="button" className="btn-ghost" onClick={() => go("closed")}>Cancel</button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </>
  );
}
