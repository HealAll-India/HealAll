"use client";

import { useCallback, useEffect, useState } from "react";

import { getPublicSignupMode } from "@/lib/api/signup-mode";

/**
 * Whether joining needs an invite code, and the bot check key for joining
 * without one. Starts as true and stays true if the
 * API can't say, so the form never offers what the server would refuse.
 * Call `recheck` after a refused sign-up: the team may have just changed it.
 */
export function useInviteRequired() {
  const [required, setRequired] = useState(true);
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let active = true;
    getPublicSignupMode()
      .then((mode) => {
        if (!active) return;
        setRequired(mode.invite_required !== false);
        setSiteKey(mode.bot_check_site_key ?? null);
      })
      .catch(() => {
        if (active) setRequired(true);
      });
    return () => {
      active = false;
    };
  }, [round]);

  const recheck = useCallback(() => setRound((r) => r + 1), []);
  return { required, siteKey, recheck };
}
