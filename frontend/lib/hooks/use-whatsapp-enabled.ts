"use client";

import { useEffect, useState } from "react";

import { getWhatsAppConfig } from "@/lib/api/whatsapp";

/** False until the API says WhatsApp sign-in is on, and whenever it can't say. */
export function useWhatsAppEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    getWhatsAppConfig()
      .then((config) => {
        if (active) setEnabled(config.enabled === true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return enabled;
}
