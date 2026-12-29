"use client";

import { useEffect, useState } from "react";

import { getWhatsAppConfig } from "@/lib/api/whatsapp";

const TRIAL_KEY = "healall-whatsapp-test";

/** Whether this browser joined the team's test, on /whatsapp-test. */
export function inWhatsAppTrial(): boolean {
  try {
    return localStorage.getItem(TRIAL_KEY) === "1";
  } catch {
    return false; // storage blocked
  }
}

export function setWhatsAppTrial(joined: boolean): void {
  if (joined) localStorage.setItem(TRIAL_KEY, "1");
  else localStorage.removeItem(TRIAL_KEY);
}

/** False until the API says WhatsApp sign-in is on, and whenever it can't say. */
export function useWhatsAppEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    getWhatsAppConfig()
      .then((config) => {
        if (active) setEnabled(config.enabled === true || (config.trial === true && inWhatsAppTrial()));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return enabled;
}
