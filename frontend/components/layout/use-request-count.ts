"use client";

import { useEffect, useState } from "react";

import { listIncomingRequests } from "@/lib/api/messages";

/** Pages that accept or decline a request dispatch this to refresh the badge. */
export const MESSAGE_REQUESTS_CHANGED = "healall:message-requests-changed";

/**
 * How many members are waiting for this member to accept a message request,
 * for the Messages badge. Refetched on navigation, window focus and
 * MESSAGE_REQUESTS_CHANGED; a failure hides the badge.
 */
export function useRequestCount(token: string | null, pathname: string): number | null {
  // Kept with the token it was fetched for, so another member's count never shows.
  const [result, setResult] = useState<{ token: string; count: number | null } | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    window.addEventListener("focus", bump);
    window.addEventListener(MESSAGE_REQUESTS_CHANGED, bump);
    return () => {
      window.removeEventListener("focus", bump);
      window.removeEventListener(MESSAGE_REQUESTS_CHANGED, bump);
    };
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    listIncomingRequests(token)
      .then((items) => {
        if (active) setResult({ token, count: items.length });
      })
      .catch(() => {
        if (active) setResult({ token, count: null });
      });
    return () => {
      active = false;
    };
  }, [token, pathname, tick]);

  if (!token || result?.token !== token) return null;
  return result.count;
}
