"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, HandHelping, ShieldCheck } from "lucide-react";

import { InviteCodeForm } from "@/components/profile/invite-code-form";
import { AskFirst } from "@/components/ui/ask-first";
import { offerHelp, withdrawHelp } from "@/lib/api/cases";
import { ApiError } from "@/lib/api/client";
import { dayAndTime } from "@/lib/format";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { PostCaseInfo } from "@/lib/types/api";
import { doubleTap } from "@/lib/ui/double-tap";

interface Props {
  token: string;
  myCase: PostCaseInfo;
  authorName: string;
  /** Whether the viewer sees the exact address already: an admin, the coordinator or a verifier who checked it. */
  seesAddress: boolean;
  /** Reads the post again: joining or leaving changes what it shows. */
  onChanged: () => Promise<void>;
}

/** Asking to join a request's case, and where that stands. The author decides. */
export function JoinCase({ token, myCase, authorName, seesAddress, onChanged }: Props) {
  const viewerId = useAuthStore((state) => state.user?.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // For screen readers: what the last button did.
  const [done, setDone] = useState("");
  const status = myCase.helper_status;
  // Closing or closed, and they're not on it.
  const over = status !== "active" && !myCase.open;

  async function change(call: () => Promise<unknown>, success: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setDone("");
    try {
      await call();
      setDone(success);
      await onChanged();
      await doubleTap();
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      // Refused, not failed: the author answered or the case changed since this page read it.
      if (err instanceof ApiError && [403, 404, 409, 429].includes(err.status)) await onChanged();
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (over && !error) return null;

  return (
    <section className="card stack" aria-labelledby="pd-join-title">
      <h2 id="pd-join-title" className="pd-section-title">{status === "active" ? "You're helping" : "Help on this case"}</h2>
      {over ? null : status === "active" ? (
        <>
          {myCase.needs_id ? (
            <>
              <p className="pd-muted">
                {authorName} accepted you, so you can see the case&apos;s notes. The exact address shows here once your ID
                is verified, to keep home visits safer. You can help without a visit meanwhile.
              </p>
              <VerifyLink />
            </>
          ) : (
            <p className="pd-muted">{authorName} accepted you, so you can see the exact address and the case&apos;s notes.</p>
          )}
          <Link href={`/cases/${myCase.id}`} className="btn-secondary pd-join__action">
            Open the case <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </>
      ) : status === "pending" ? (
        <>
          <p className="pd-muted">
            You asked to join. {seesAddress
              ? `${authorName} decides.`
              : myCase.needs_id
                ? `If ${authorName} accepts, you can help without a visit. The exact address also needs your ID to be verified.`
                : `The exact address shows here if ${authorName} accepts.`}
          </p>
          {myCase.needs_id ? <VerifyLink /> : null}
          <AskFirst
            className="pd-join__action"
            question="Take back your request?"
            detail="You can ask again whenever you like."
            confirm="Take it back"
            keep="Keep it"
            danger
            busy={busy || !viewerId}
            onConfirm={async () => !!viewerId && change(() => withdrawHelp(token, myCase.id, viewerId), "You've taken back your request.")}
          >
            Take back your request
          </AskFirst>
        </>
      ) : myCase.ask_again_at ? (
        <p className="pd-muted">
          You asked to join, but you&apos;re not on this case now. You can ask again from {dayAndTime(myCase.ask_again_at)}.
        </p>
      ) : myCase.needs_invite ? (
        <>
          <p className="pd-muted">
            {myCase.needs_id
              ? "To help in person you need an invite code, then a verified ID. Add your code first."
              : "To help in person you need an invite code."}{" "}
            You can still comment, or use I can help to chat with {authorName}.
          </p>
          <InviteCodeForm
            token={token}
            onAdded={async () => {
              setDone("Your invite code was added.");
              await onChanged();
            }}
          />
        </>
      ) : (
        <>
          <p className="pd-muted">
            {myCase.needs_id
              ? "Helpers see the case's notes, and the exact address once their ID is verified. You can join without an ID and help without a visit."
              : "Helpers see the exact address and the case's notes."}{" "}
            {authorName} decides who joins.
          </p>
          <button
            type="button"
            className="btn-secondary pd-join__action"
            disabled={busy}
            onClick={() => change(() => offerHelp(token, myCase.id), "Your request to join was sent.")}
          >
            <HandHelping size={18} aria-hidden="true" /> Ask to join
          </button>
        </>
      )}
      <p className="sr-only" role="status">{done}</p>
      {error ? <p className="notice notice--error" role="alert">{error}</p> : null}
    </section>
  );
}

function VerifyLink() {
  return (
    <Link href="/verify-id" className="btn-secondary pd-join__action">
      <ShieldCheck size={18} aria-hidden="true" /> Verify your ID
    </Link>
  );
}
