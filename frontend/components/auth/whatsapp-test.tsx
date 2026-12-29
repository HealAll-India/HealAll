"use client";

import Link from "next/link";
import { useState } from "react";

import { setWhatsAppTrial } from "@/lib/hooks/use-whatsapp-enabled";

/** The team opens this once to see the WhatsApp button before everyone else does. */
export function WhatsAppTest() {
  const [state, setState] = useState<"start" | "on" | "off" | "blocked">("start");

  function choose(joined: boolean) {
    try {
      setWhatsAppTrial(joined);
      setState(joined ? "on" : "off");
    } catch {
      setState("blocked");
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-card">
        <h1 className="auth-title">Test WhatsApp sign-in</h1>
        <p className="auth-subtitle">For the HealAll team. It shows the WhatsApp button in this browser only.</p>
        {state === "on" ? (
          <>
            <p className="notice" role="status">The button shows in this browser while a test is running.</p>
            <Link href="/login" className="btn-primary btn-block">Go to sign in</Link>
          </>
        ) : (
          <button type="button" className="btn-block" onClick={() => choose(true)}>Show the button here</button>
        )}
        {state === "off" ? <p className="notice" role="status">The button is hidden in this browser again.</p> : null}
        {state === "blocked" ? (
          <p className="notice notice--error" role="alert">This browser blocks saved settings, so the test can&apos;t run here.</p>
        ) : null}
        <button type="button" className="btn-ghost btn-block" onClick={() => choose(false)}>Hide it here</button>
      </div>
    </main>
  );
}
