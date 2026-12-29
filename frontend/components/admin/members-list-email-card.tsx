"use client";

import { useEffect, useRef, useState } from "react";
import { CircleAlert } from "lucide-react";

import { getMembersListEmail, sendMembersListEmail } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { MembersListEmailSummary } from "@/lib/types/api";

function members(n: number): string {
  return `${n.toLocaleString("en-IN")} ${n === 1 ? "member" : "members"}`;
}

/**
 * Sends the email about the member list to every member, once each. The API
 * sends a batch per call and remembers who got it, so stopping or pressing
 * again is safe. Shows nothing until the API has it.
 */
export function MembersListEmailCard() {
  const token = useAuthStore((s) => s.accessToken);
  const [email, setEmail] = useState<MembersListEmailSummary | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentNow, setSentNow] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onPage = useRef(true);

  useEffect(() => {
    onPage.current = true;
    if (token) {
      getMembersListEmail(token)
        .then((res) => {
          if (onPage.current) setEmail(res);
        })
        .catch(() => undefined);
    }
    return () => {
      onPage.current = false;
    };
  }, [token]);

  if (!email || !token) return null;
  const today = Math.min(email.to_send, email.left_today);

  async function send() {
    if (!token) return;
    setSending(true);
    setError(null);
    let total = 0;
    setSentNow(0);
    try {
      // Leaving the page stops after the batch that is under way.
      while (onPage.current) {
        const batch = await sendMembersListEmail(token);
        total += batch.sent;
        setSentNow(total);
        const failed = batch.refused + batch.unclear;
        if (failed > 0) {
          setError(`${failed} didn't go through. Wait a few minutes, then press Send again. Nobody gets it twice.`);
        }
        if (batch.sent === 0 || failed >= 3 || batch.to_send === 0 || batch.left_today === 0) break;
      }
    } catch (err) {
      const why = err instanceof ApiError ? err.message : "That didn't work.";
      setError(`${why} You can press Send again in a few minutes. Nobody gets it twice.`);
    }
    try {
      setEmail(await getMembersListEmail(token));
    } catch {
      // The counts stay as they were; the message above says how it went.
    }
    setConfirming(false);
    setSending(false);
  }

  return (
    <section className="signup-mode" aria-labelledby="members-email-title">
      <h2 id="members-email-title" className="section-title">Email about the members list</h2>
      <p className="signup-mode__text">
        {email.to_send > 0
          ? `${members(email.to_send)} still to get it, ${email.sent.toLocaleString("en-IN")} sent.`
          : `Sent to ${members(email.sent)}. Nobody is left.`}
      </p>
      {email.unsure > 0 ? (
        <p className="signup-mode__meta">
          We can&apos;t tell if it reached {members(email.unsure)}. They won&apos;t be tried again, so nobody gets it twice.
        </p>
      ) : null}

      {email.out_of_date ? (
        <p className="signup-mode__meta">The list has opened, so this email is out of date and can&apos;t be sent.</p>
      ) : email.to_send === 0 ? null : today === 0 ? (
        <p className="signup-mode__meta">
          Today&apos;s {email.daily_limit} are used up. The rest can go after 5:30 AM India time, when the day&apos;s
          free emails start again.
        </p>
      ) : confirming ? (
        <div className="signup-mode__confirm">
          <p>
            This goes to {members(today)} now, one email each, and can&apos;t be unsent.
            {email.to_send > today
              ? ` The other ${(email.to_send - today).toLocaleString("en-IN")} wait until tomorrow, so sign-in codes keep working.`
              : ""}{" "}
            Before you send, check that hello@healallindia.com receives mail and that your profile has the switch to hide.
          </p>
          <p>
            <strong>Subject:</strong> {email.subject}
          </p>
          <p className="member-email__text">{email.body.trim()}</p>
          <div className="signup-mode__actions">
            <button type="button" className="danger btn-sm" disabled={sending} onClick={() => void send()}>
              {sending ? `Sending… ${sentNow ?? 0} of ${today}` : `Send to ${members(today)}`}
            </button>
            <button type="button" className="ghost btn-sm" disabled={sending} onClick={() => setConfirming(false)}>
              Don&apos;t send
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="ghost btn-sm" onClick={() => setConfirming(true)}>
          Read it and send
        </button>
      )}

      {sentNow !== null && !sending ? (
        <p className="signup-mode__meta" role="status">Sent to {members(sentNow)} just now.</p>
      ) : null}
      {error ? (
        <p className="notice notice--error" role="alert">
          <CircleAlert size={18} aria-hidden="true" /> {error}
        </p>
      ) : null}
    </section>
  );
}
