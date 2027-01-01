"use client";

import { useEffect, useState } from "react";
import { CircleAlert, DoorClosed, DoorOpen } from "lucide-react";

import { ApiError } from "@/lib/api/client";
import { getSignupMode, setInviteRequired } from "@/lib/api/signup-mode";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { SignupModeResponse } from "@/lib/types/api";

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
  });
}

/**
 * Whether people need an invite code to join. Admins see it; only head admins
 * can change it. Shows nothing until the API has the switch.
 */
export function SignupModeCard({ canChange }: { canChange: boolean }) {
  const token = useAuthStore((s) => s.accessToken);
  const [mode, setMode] = useState<SignupModeResponse | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let current = true;
    getSignupMode(token)
      .then((res) => {
        if (current) setMode(res);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [token]);

  if (!mode || !token) return null;
  const open = !mode.invite_required;

  async function change(inviteRequired: boolean) {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      setMode(await setInviteRequired(token, inviteRequired));
      setConfirming(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="signup-mode" aria-labelledby="signup-mode-title">
      <div className="signup-mode__head">
        <h2 id="signup-mode-title" className="section-title">Who can join</h2>
        <span className={`mod-badge mod-tone--${open ? "warning" : "success"}`}>
          {open ? <DoorOpen size={15} aria-hidden="true" /> : <DoorClosed size={15} aria-hidden="true" />}
          {open ? "Anyone" : "Invite code only"}
        </span>
      </div>
      <p className="signup-mode__text">
        {open
          ? `Anyone 18 or over can join without a code, up to ${mode.daily_limit} people a day. ${mode.joined_last_24h} joined that way in the last 24 hours. Until they add a code they can only look, and ask for help one request at a time, which your team checks.`
          : "People need a code from this page to join."}
      </p>
      {mode.changed_at ? (
        <p className="signup-mode__meta">
          Last changed {formatWhen(mode.changed_at)}{mode.changed_by ? ` by ${mode.changed_by}` : ""}
        </p>
      ) : null}

      {!canChange ? (
        <p className="signup-mode__meta">Only a head admin can change this.</p>
      ) : open ? (
        <button type="button" className="danger btn-sm" disabled={busy} onClick={() => void change(true)}>
          {busy ? "Closing…" : "Go back to invite-only"}
        </button>
      ) : confirming ? (
        <div className="signup-mode__confirm">
          <p>
            Anyone on the internet will be able to join HealAll straight away. Without a code they can only look, and ask for help. Publish the new Terms and privacy
            policy first, and make sure someone is checking reports.
          </p>
          <div className="signup-mode__actions">
            <button type="button" className="danger btn-sm" disabled={busy} onClick={() => void change(false)}>
              {busy ? "Opening…" : "Yes, open sign-up"}
            </button>
            <button type="button" className="ghost btn-sm" disabled={busy} onClick={() => setConfirming(false)}>
              Keep invite-only
            </button>
          </div>
        </div>
      ) : !mode.bot_check_on ? (
        <p className="signup-mode__meta">Sign-up can&apos;t be opened until the bot check is turned on.</p>
      ) : (
        <button type="button" className="ghost btn-sm" onClick={() => setConfirming(true)}>
          Let people join without a code
        </button>
      )}

      {error ? (
        <p className="notice notice--error" role="alert">
          <CircleAlert size={18} aria-hidden="true" /> {error}
        </p>
      ) : null}
    </section>
  );
}
