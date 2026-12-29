import type { Metadata } from "next";

import { WhatsAppTest } from "@/components/auth/whatsapp-test";

export const metadata: Metadata = {
  title: "Test WhatsApp sign-in · HealAll",
  robots: { index: false },
};

export default function WhatsAppTestPage() {
  return <WhatsAppTest />;
}
