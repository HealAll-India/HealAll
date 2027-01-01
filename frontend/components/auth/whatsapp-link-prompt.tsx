"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";

import { WhatsAppIcon } from "@/components/community/whatsapp-icon";
import { ApiError } from "@/lib/api/client";
import { linkWhatsApp } from "@/lib/api/whatsapp";
import { useProvenWhatsApp } from "@/lib/hooks/use-proven-whatsapp";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useWhatsAppStore } from "@/lib/stores/whatsapp-store";

/**
 * Someone confirmed a number on WhatsApp, then joined or signed in another way.
 * Asks instead of linking by itself: on a shared phone or computer, the two may
 * not be the same person, and the WhatsApp could then open the other's account.
 */
export function WhatsAppLinkPrompt() {
  const phone = useProvenWhatsApp();
  const token = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);
  const setProven = useWhatsAppStore((s) => s.setProven);
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  if (result) {
    return (
      <div className="wa-prompt" role={result.ok ? "status" : "alert"}>
        <p>{result.text}</p>
        <button type="button" className="ghost" onClick={() => setResult(null)}>OK</button>
      </div>
    );
  }
  if (!phone || !token || !user || pathname === "/whatsapp") return null;

  async function link() {
    if (!token) return;
    setBusy(true);
    try {
      await linkWhatsApp(token);
      setResult({ ok: true, text: "Done. You can sign in with WhatsApp from now on." });
      setProven(null);
    } catch (err) {
      const answered = err instanceof ApiError && err.status > 0 && err.status < 500;
      setResult({
        ok: false,
        text: answered
          ? `${err.message} You can set up WhatsApp from your profile.`
          : "We couldn't set up WhatsApp just now. Please try again.",
      });
      // Only an answer from the server settles it.
      if (answered) setProven(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="wa-prompt" aria-label="WhatsApp sign-in">
      <p>
        <WhatsAppIcon size={20} /> Let WhatsApp on <strong>{phone}</strong> sign in to {user.name}&apos;s account? Say yes
        only if both are yours.
      </p>
      <div className="wa-prompt__actions">
        <button type="button" onClick={() => void link()} disabled={busy}>{busy ? "Setting up…" : "Yes, both are mine"}</button>
        <button type="button" className="ghost" onClick={() => setProven(null)} disabled={busy}>No</button>
      </div>
    </section>
  );
}
