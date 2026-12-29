"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

import { ApiError } from "@/lib/api/client";
import { whatsAppNotMe } from "@/lib/api/whatsapp";
import { useAuthStore } from "@/lib/stores/auth-store";

/**
 * Where "This wasn't me" in our emails leads. Needs a press, because mail
 * scanners open links by themselves.
 */
export function WhatsAppNotMe() {
  const clearSession = useAuthStore((s) => s.clearSession);
  const [state, setState] = useState<"ask" | "busy" | "done">("ask");
  const [error, setError] = useState<string | null>(null);

  async function stop() {
    setState("busy");
    setError(null);
    try {
      await whatsAppNotMe(window.location.hash.slice(1));
      clearSession();
      setState("done");
    } catch (err) {
      const bad = err instanceof ApiError && err.status === 422;
      setError(
        bad
          ? "This link has expired. Write to hello@healallindia.com and we'll help."
          : err instanceof ApiError ? err.message : "Something went wrong. Please try again."
      );
      setState("ask");
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-card">
        <Link href="/" className="auth-brand">
          <Image src="/heart-mark.png" alt="" width={36} height={36} />
          HealAll
        </Link>
        {state === "done" ? (
          <>
            <h1 className="auth-title">Your account is safe again</h1>
            <p className="auth-subtitle">
              WhatsApp no longer signs in to it, and every device will be signed out within 15 minutes. If anything looks
              wrong, write to <a href="mailto:hello@healallindia.com">hello@healallindia.com</a>.
            </p>
            <Link href="/login" className="btn-primary btn-block">Sign in with Google or email</Link>
          </>
        ) : (
          <>
            <h1 className="auth-title">Stop WhatsApp sign-in?</h1>
            <p className="auth-subtitle">
              This stops WhatsApp from signing in to your account and signs it out on every device, this one too. Your posts and
              messages stay.
            </p>
            <button type="button" className="btn-block" onClick={() => void stop()} disabled={state === "busy"}>
              {state === "busy" ? "Working…" : "Stop it and sign out everywhere"}
            </button>
          </>
        )}
        {error ? <p className="notice notice--error" role="alert">{error}</p> : null}
      </div>
    </main>
  );
}
