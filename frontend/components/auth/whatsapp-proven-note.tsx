"use client";

import { Check } from "lucide-react";

import { useProvenWhatsApp } from "@/lib/hooks/use-proven-whatsapp";

/** On the sign-in and join pages, after WhatsApp confirmed a number that no account uses yet. */
export function WhatsAppProvenNote({ joining }: { joining: boolean }) {
  const phone = useProvenWhatsApp();
  if (!phone) return null;
  return (
    <div className="notice notice--success" role="status">
      <Check size={18} aria-hidden="true" />
      <p>
        WhatsApp confirmed <strong>{phone}</strong>.{" "}
        {joining
          ? "Confirm your email once to finish joining. After that, WhatsApp alone signs you in."
          : "Sign in once with Google or your email. After that, WhatsApp alone signs you in."}
      </p>
    </div>
  );
}
