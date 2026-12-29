"use client";

import { useState } from "react";
import Link from "next/link";

import { Avatar } from "@/components/ui/avatar";
import { VerifiedBadge } from "@/components/ui/verified-badge";
import { relativeTime } from "@/lib/format";
import type { IncomingRequest } from "@/lib/types/api";

interface Props {
  request: IncomingRequest;
  onAccept: (request: IncomingRequest) => Promise<void>;
  onDecline: (request: IncomingRequest) => Promise<void>;
}

/** Someone who offered help or asked to talk: who, about which request, and Accept or Decline. */
export function RequestRow({ request, onAccept, onDecline }: Props) {
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const { from_member: from } = request;

  async function run(kind: "accept" | "decline") {
    setBusy(kind);
    try {
      await (kind === "accept" ? onAccept(request) : onDecline(request));
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="req-row">
      <Avatar name={from.name} src={from.avatar_url} />
      <div className="req-row__body">
        <div className="conv-row__top">
          <span className="conv-row__name">{from.name}</span>
          <time className="conv-row__time" dateTime={request.created_at}>{relativeTime(request.created_at)}</time>
        </div>
        <VerifiedBadge level={from.verification_level} />
        <p className="req-row__about">
          {request.post_title && request.post_id ? (
            <>
              {request.sent_by_author ? "Wants to talk about" : "Wants to help with"} <Link href={`/posts/${request.post_id}`}>{request.post_title}</Link>
            </>
          ) : (
            "Would like to message you"
          )}
        </p>
        <div className="req-row__actions">
          <button type="button" className="btn-sm" onClick={() => run("accept")} disabled={busy !== null}>
            {busy === "accept" ? "Opening…" : "Accept"}
          </button>
          <button type="button" className="ghost btn-sm" onClick={() => run("decline")} disabled={busy !== null}>
            {busy === "decline" ? "Declining…" : "Decline"}
          </button>
        </div>
      </div>
    </li>
  );
}
