import type { Metadata } from "next";

import { WhatsAppFlow } from "@/components/auth/whatsapp-flow";

export const metadata: Metadata = {
  title: "Continue with WhatsApp · HealAll",
  robots: { index: false },
};

export default function WhatsAppPage() {
  return <WhatsAppFlow />;
}
