"use client";

import { useCallback, useEffect, useState } from "react";

import { getPublicSignupMode } from "@/lib/api/signup-mode";

/**
 * Whether joining needs an invite code. Starts as true and stays true if the
 * API can't say, so the form never offers what the server would refuse.
 * Call `recheck` after a refused sign-up: the team may have just changed it.
 */
export function useInviteRequired() {
  const [required, setRequired] = useState(true);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let active = true;
    getPublicSignupMode()
      .then((mode) => {
        if (active) setRequired(mode.invite_required !== false);
      })
      .catch(() => {
        if (active) setRequired(true);
      });
    return () => {
      active = false;
    };
  }, [round]);

  const recheck = useCallback(() => setRound((r) => r + 1), []);
  return { required, recheck };
}
