"use client";

import { useCallback, useEffect, useState } from "react";

import { getGoogleNonce } from "@/lib/api/auth";

interface GoogleNonceState {
  /** True once the nonce request has finished, whether it worked or not. */
  ready: boolean;
  /** The server-issued nonce, or null when the request failed. */
  nonce: string | null;
}

/**
 * Fetches the single-use nonce for Google sign-in.
 *
 * The Google button reads its nonce only when it first renders, so it must
 * not render until `ready` is true, and it should be keyed by `nonce` so a
 * new nonce gets a new button. Call `refresh` after a failed sign-in: the
 * server uses each nonce once.
 */
export function useGoogleNonce() {
  const [state, setState] = useState<GoogleNonceState>({ ready: false, nonce: null });
  const [round, setRound] = useState(0);

  useEffect(() => {
    let active = true;
    getGoogleNonce()
      .then((res) => {
        if (active) setState({ ready: true, nonce: res.nonce });
      })
      .catch(() => {
        // Non-fatal: with no nonce the backend verifies the token only.
        if (active) setState({ ready: true, nonce: null });
      });
    return () => {
      active = false;
    };
  }, [round]);

  const refresh = useCallback(() => {
    setState({ ready: false, nonce: null });
    setRound((r) => r + 1);
  }, []);

  return { ...state, refresh };
}

/** Words a member understands for a failed Google sign-in. */
export function googleErrorText(message: string | null | undefined, fallback: string): string {
  if (!message) return fallback;
  if (/nonce|session expired/i.test(message)) {
    return "Google sign-in didn't finish. Please tap the Google button again.";
  }
  return message;
}
