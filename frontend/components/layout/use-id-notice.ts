"use client";

import { useEffect, useState } from "react";

import { getIdentityStatus, type IdentityStatus } from "@/lib/api/identity";
import { ID_NOTICE_REST_DAYS } from "@/lib/data/id-notice";
import { useAuthStore } from "@/lib/stores/auth-store";

const CLOSED_KEY = "healall-id-notice-closed";
const ID_VERIFIED_LEVEL = 2;

/**
 * Whether to invite this member to verify their ID, and with which words.
 *
 * Null while ID checks are off, for members who are verified or waiting for an
 * admin, on the ID page itself, and for the rest of a visit that had an
 * announcement to show. Only the day it was closed is remembered, on the device.
 */
export function useIdNotice(unread: number | null, verificationLevel: number, pathname: string) {
  const [resting, setResting] = useState(isResting);
  const [hadNews, setHadNews] = useState(false);
  const [status, setStatus] = useState<IdentityStatus | null>(null);
  if (unread && !hadNews) setHadNews(true);

  const wanted =
    unread === 0 && !hadNews && !resting && verificationLevel < ID_VERIFIED_LEVEL && !pathname.startsWith("/verify-id");

  // Asked again after a visit to the ID page, where the answer may have changed.
  useEffect(() => {
    const token = useAuthStore.getState().accessToken;
    if (!wanted || !token) return;
    let active = true;
    getIdentityStatus(token)
      .then((loaded) => {
        if (active) setStatus(loaded);
      })
      // No notice then: the profile still leads to the ID page.
      .catch(() => undefined);
    return () => {
      active = false;
      setStatus(null);
    };
  }, [wanted]);

  function close() {
    setResting(true);
    try {
      localStorage.setItem(CLOSED_KEY, new Date().toISOString());
    } catch {
      // Not saved: it shows again next time.
    }
  }

  return { kind: wanted ? noticeKind(status) : null, close };
}

function noticeKind(status: IdentityStatus | null): "invite" | "retry" | null {
  if (!status?.enabled || status.verification_level >= ID_VERIFIED_LEVEL) return null;
  if (!status.check) return "invite";
  return status.check.status === "rejected" ? "retry" : null;
}

function isResting(): boolean {
  try {
    const closed = Date.parse(localStorage.getItem(CLOSED_KEY) ?? "");
    return Date.now() - closed < ID_NOTICE_REST_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}
