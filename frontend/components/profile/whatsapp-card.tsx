"use client";

import Link from "next/link";
import { useState } from "react";

import { ApiError } from "@/lib/api/client";
import { unlinkWhatsApp } from "@/lib/api/whatsapp";
import { useWhatsAppEnabled } from "@/lib/hooks/use-whatsapp-enabled";

const TEAM_ROLES = new Set(["case_verifier", "case_owner", "moderator", "admin", "head_admin"]);

interface Props {
  token: string;
  roles: string[];
  linked: boolean;
  phone: string | null;
  onUnlinked: () => void;
}

/** Set up or stop sign-in by WhatsApp. Hidden while it's off, unless there is something to stop. */
export function WhatsAppCard({ token, roles, linked, phone, onUnlinked }: Props) {
  const enabled = useWhatsAppEnabled();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Team accounts sign in with Google or email only.
  if (!linked && (!enabled || roles.some((role) => TEAM_ROLES.has(role)))) return null;

  async function stop() {
    setBusy(true);
    setError(null);
    try {
      await unlinkWhatsApp(token);
      onUnlinked();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn't change this. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack prof-section" aria-labelledby="prof-whatsapp-title">
      <h2 id="prof-whatsapp-title" className="prof-section__title">Sign in with WhatsApp</h2>
      {linked ? (
        <>
          <p className="prof-hint">
            WhatsApp{phone ? <> on <strong>{phone}</strong></> : null} can sign in to your account. Changed your number? Stop
            this, then set it up again.
          </p>
          <button type="button" className="ghost prof-fit" onClick={() => void stop()} disabled={busy}>
            {busy ? "Stopping…" : "Stop using WhatsApp to sign in"}
          </button>
        </>
      ) : (
        <>
          <p className="prof-hint">Send us one WhatsApp message, and you can sign in that way from then on. It&apos;s free.</p>
          <Link href="/whatsapp" className="btn-ghost prof-fit">Set up WhatsApp</Link>
        </>
      )}
      {error ? <p className="notice notice--error" role="alert">{error}</p> : null}
    </section>
  );
}
