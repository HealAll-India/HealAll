"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";

import { getIdentityStatus, type IdentityStatus } from "@/lib/api/identity";

/** The way to the ID page. Shows nothing while ID checks are off, unless there is a check to remove. */
export function IdCheckCard({ token }: { token: string }) {
  const [status, setStatus] = useState<IdentityStatus | null>(null);

  useEffect(() => {
    let live = true;
    getIdentityStatus(token)
      .then((loaded) => {
        if (live) setStatus(loaded);
      })
      .catch(() => {}); // an optional extra: the profile works without it
    return () => {
      live = false;
    };
  }, [token]);

  if (!status || (!status.enabled && !status.check)) return null;
  const text =
    status.check?.status === "approved"
      ? "Your ID is verified"
      : status.check?.status === "pending"
        ? "Your ID is waiting for an admin"
        : status.check
          ? "Your ID wasn't accepted. See why"
          : "Verify your ID to help in person";
  return (
    <nav className="card prof-links" aria-label="ID check">
      <Link href="/verify-id">
        {text}
        <ChevronRight size={18} aria-hidden="true" />
      </Link>
    </nav>
  );
}
