"use client";

import Link from "next/link";

import { WhatsAppIcon } from "@/components/community/whatsapp-icon";
import { useProvenWhatsApp } from "@/lib/hooks/use-proven-whatsapp";
import { useWhatsAppEnabled } from "@/lib/hooks/use-whatsapp-enabled";

/** The way in by WhatsApp, on the sign-in and join pages. Renders nothing while it's off. */
export function WhatsAppButton() {
  const enabled = useWhatsAppEnabled();
  const proven = useProvenWhatsApp();
  if (!enabled || proven) return null;
  return (
    <Link href="/whatsapp" className="btn-ghost btn-block wa-button">
      <WhatsAppIcon size={20} /> Continue with WhatsApp
    </Link>
  );
}
