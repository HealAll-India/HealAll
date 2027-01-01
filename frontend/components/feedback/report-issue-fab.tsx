"use client";

import { useEffect, useRef, useState } from "react";

import { submitIssueReport } from "@/lib/api/issue-reports";

type Status = "idle" | "loading" | "success" | "short" | "error";

export function ReportIssueFab() {
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [issueUrl, setIssueUrl] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  function toggleOpen() {
    setOpen((prev) => {
      const next = !prev;
      // Reset on every open/close transition so a stale success/error from
      // a previous submission never lingers when the panel reopens.
      setStatus("idle");
      setIssueUrl(null);
      return next;
    });
  }

  function closePanel() {
    setOpen(false);
    setStatus("idle");
    setIssueUrl(null);
  }

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") closePanel();
    }
    function onClick(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        closePanel();
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (description.trim().length < 10) {
      setStatus("short");
      return;
    }
    setStatus("loading");
    try {
      const res = await submitIssueReport({
        description: description.trim(),
        contact_email: email.trim() || undefined,
        // Without what follows the path: that can be an invite code.
        page_url: window.location.origin + window.location.pathname,
        website
      });
      // Only a definitive backend failure (res.ok === false) should be shown
      // to the user as an error. A partial fan-out — at least one sink landed —
      // is still a success from the user's perspective: the report reached us.
      // issue_url may be null (e.g. email succeeded but GitHub failed); in
      // that case we just skip the "Track it on GitHub" affordance.
      if (!res.ok) {
        setStatus("error");
        return;
      }
      setIssueUrl(res.issue_url ?? null);
      setStatus("success");
      setDescription("");
      setEmail("");
    } catch {
      setStatus("error");
    }
  }

  return (
    <div className="fab-root" ref={rootRef}>
      {open && (
        <div className="fab-panel" role="dialog" aria-label="Report an issue">
          {status === "success" ? (
            <div className="stack">
              <p className="fab-panel__title">Thanks, your report is logged.</p>
              <p className="fab-panel__note">
                We&apos;ll take a look soon.{" "}
                {issueUrl ? (
                  <>
                    Track it on{" "}
                    <a href={issueUrl} target="_blank" rel="noopener noreferrer">
                      GitHub
                    </a>
                    .
                  </>
                ) : (
                  <>
                    Browse open reports on{" "}
                    <a
                      href="https://github.com/HealAll-India/HealAll/issues?q=label%3Auser-report"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      GitHub
                    </a>
                    .
                  </>
                )}
              </p>
              <div className="row">
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={closePanel}
                >
                  Close
                </button>
              </div>
            </div>
          ) : (
            <form className="stack" onSubmit={handleSubmit}>
              <p className="fab-panel__title">Found a bug or have feedback?</p>
              <p id="fab-public-note" className="fab-panel__note">
                Reports can be read by anyone on GitHub, so leave out names, phone numbers and addresses. Your email
                isn&apos;t shown there.
              </p>
              <textarea
                required
                minLength={10}
                maxLength={2000}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What happened? Steps to reproduce help us a lot."
                aria-label="What went wrong"
                aria-describedby="fab-public-note"
                className="fab-panel__textarea"
              />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Your email (optional)"
                aria-label="Your email (optional)"
                autoComplete="email"
                className="fab-panel__input"
              />
              <input
                type="text"
                name="website"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                className="visually-hidden"
                aria-hidden="true"
              />
              <div className="row fab-panel__actions">
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={closePanel}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-sm" disabled={status === "loading"}>
                  {status === "loading" ? "Sending…" : "Send"}
                </button>
              </div>
              {status === "short" && (
                <p className="error" role="alert">Please write at least 10 characters so we can follow it.</p>
              )}
              {status === "error" && (
                <p className="error" role="alert">
                  Couldn&apos;t send. Please try again later, or write to{" "}
                  <a href="mailto:hello@healallindia.com">hello@healallindia.com</a>.
                </p>
              )}
            </form>
          )}
        </div>
      )}
      <button
        type="button"
        className="fab-button"
        aria-label={open ? "Close report form" : "Report an issue"}
        aria-expanded={open}
        onClick={toggleOpen}
      >
        <span aria-hidden="true">💬</span>
        <span className="fab-button__label">Report issue</span>
      </button>
    </div>
  );
}

export default ReportIssueFab;
