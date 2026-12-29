import type { Metadata } from "next";

import { WhatsAppNotMe } from "@/components/auth/whatsapp-not-me";

export const metadata: Metadata = {
  title: "This wasn't me · HealAll",
  robots: { index: false },
  referrer: "no-referrer",
};

export default function WhatsAppNotMePage() {
  return <WhatsAppNotMe />;
}
