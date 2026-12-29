"use client";

import { useState } from "react";
import { CircleAlert, CircleCheck, Clock } from "lucide-react";

import { ApiError } from "@/lib/api/client";
import { ID_LABEL, type IdentityCheck, type RejectReason, withdrawIdentity } from "@/lib/api/identity";

const WHY_NOT: Record<RejectReason, string> = {
  name_mismatch: "The name on it doesn't match your HealAll name. Change your profile name to match, then try again.",
  unreadable: "The picture wasn't clear enough to read. Try again in good light.",
  number_visible: "The ID number could still be read, so we deleted the picture. Cover it fully and try again.",
  aadhaar_not_allowed: "It was an Aadhaar, which we don't accept as a picture, so we deleted it. Use the Aadhaar option or another ID.",
  under_18: "HealAll is for people 18 and over, and this ID doesn't show that you are.",
  not_accepted: "We couldn't accept this ID. Try a different one.",
  file_expired: "The picture expired before anyone could check it. Sorry about that. Please send it again.",
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

interface Props {
  token: string;
  check: IdentityCheck;
  onWithdrawn: () => void;
}

/** Where the member's check stands, and the way to take it back. */
export function CurrentCheck({ token, check, onWithdrawn }: Props) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const waiting = check.status === "pending";

  async function withdraw() {
    setBusy(true);
    setError(null);
    try {
      await withdrawIdentity(token);
      onWithdrawn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn't remove it. Please try again.");
      setBusy(false);
    }
  }

  if (check.status === "rejected") {
    return (
      <div className="notice notice--warning" role="status">
        <CircleAlert size={18} aria-hidden="true" />
        <p>
          <strong>Your {ID_LABEL[check.id_type].toLowerCase()} wasn&apos;t accepted.</strong>{" "}
          {check.reject_reason ? WHY_NOT[check.reject_reason] : ""}
        </p>
      </div>
    );
  }

  return (
    <section className="card idv-state" aria-labelledby="idv-state-title">
      <span className="idv-state__icon" data-waiting={waiting} aria-hidden="true">
        {waiting ? <Clock size={26} /> : <CircleCheck size={26} />}
      </span>
      <h2 id="idv-state-title" className="section-title">
        {waiting ? "Waiting for an admin" : "Your ID is verified"}
      </h2>
      <p className="idv-state__text">
        {waiting
          ? "An admin will check your picture. You can keep using HealAll meanwhile."
          : "Other members see an ID verified badge next to your name, never your ID or its details. When someone accepts your help, you can see their exact address."}
      </p>
      <dl className="idv-facts">
        <div>
          <dt>ID</dt>
          <dd>
            {ID_LABEL[check.id_type]}
            {check.last4 ? `, ending ${check.last4}` : ""}
          </dd>
        </div>
        <div>
          <dt>{waiting ? "Sent" : "Checked"}</dt>
          <dd>{day(check.decided_at ?? check.consented_at)}</dd>
        </div>
      </dl>
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {asking ? (
        <div className="idv-confirm">
          <p>
            {waiting
              ? "This deletes the picture and your request."
              : "This deletes what we kept and removes your badge. You may stop seeing the exact address of people you help. You can verify again later."}
          </p>
          <div className="idv-confirm__buttons">
            <button type="button" className="danger" disabled={busy} onClick={() => void withdraw()}>
              {busy ? "Removing…" : "Remove it"}
            </button>
            <button type="button" className="ghost" disabled={busy} onClick={() => setAsking(false)}>
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="ghost" onClick={() => setAsking(true)}>
          {waiting ? "Take my picture back" : "Remove my ID check"}
        </button>
      )}
    </section>
  );
}
