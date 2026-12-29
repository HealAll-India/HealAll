"use client";

import { useEffect } from "react";

import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useWhatsAppStore } from "@/lib/stores/whatsapp-store";

/** The number WhatsApp just confirmed in this tab ("+91…"), while the server still remembers it. */
export function useProvenWhatsApp(): string | null {
  const hydrated = useHydrated();
  const proven = useWhatsAppStore((s) => s.proven);
  const setProven = useWhatsAppStore((s) => s.setProven);

  useEffect(() => {
    if (!proven) return;
    const timer = setTimeout(() => setProven(null), Math.max(0, proven.until - Date.now()));
    return () => clearTimeout(timer);
  }, [proven, setProven]);

  return hydrated && proven ? proven.phone : null;
}
