"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck, IdCard, ScanQrCode, ShieldCheck } from "lucide-react";

import { AadhaarForm } from "@/components/identity/aadhaar-form";
import { CurrentCheck } from "@/components/identity/current-check";
import { OtherIdForm } from "@/components/identity/other-id-form";
import { AuthRequired } from "@/components/ui/auth-required";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ListSkeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/client";
import { getIdentityStatus, type IdentityCheck, type IdentityStatus } from "@/lib/api/identity";
import { CONSENT_VERSION } from "@/lib/identity/consent";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";

type Way = "aadhaar" | "other";

export default function VerifyIdPage() {
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  const memberId = useAuthStore((s) => s.user?.id ?? null);

  // undefined while loading; null when this API has no ID checks.
  const [status, setStatus] = useState<IdentityStatus | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  const [way, setWay] = useState<Way | null>(null);
  const [reloads, setReloads] = useState(0);

  // Once per member, not per token: a renewal must not reset a half-filled form.
  useEffect(() => {
    const current = useAuthStore.getState().accessToken;
    if (!memberId || !current) return;
    let live = true;
    getIdentityStatus(current)
      .then((loaded) => {
        if (live) setStatus(loaded);
      })
      .catch((err) => {
        if (live) setError(err instanceof ApiError ? err.message : "We couldn't load this page.");
      });
    return () => {
      live = false;
    };
  }, [memberId, reloads]);

  function setCheck(check: IdentityCheck | null) {
    const level = check?.status === "approved" ? 2 : Math.min(status?.verification_level ?? 1, 1);
    setStatus((prev) => (prev ? { ...prev, check, verification_level: level } : prev));
    setWay(null);
    setRemoved(check === null);
    const { user, updateSession } = useAuthStore.getState();
    if (user) updateSession({ ...user, verification_level: level });
  }

  if (!hydrated) return null;
  if (!token) return <AuthRequired />;

  return (
    <main className="page idv-page">
      <PageHeader
        title="Verify your ID"
        subtitle="Needed only to help someone in person: you see their exact address once they accept you. Asking for help never needs an ID."
      />
      {removed ? (
        <div className="notice notice--success" role="status">
          <CircleCheck size={18} aria-hidden="true" />
          <p>Done. Your ID check is deleted.</p>
        </div>
      ) : null}
      {error ? (
        <div className="notice notice--error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <p>{error}</p>
          <button
            type="button"
            className="ghost btn-sm"
            onClick={() => {
              setError(null);
              setReloads((n) => n + 1);
            }}
          >
            Try again
          </button>
        </div>
      ) : status === undefined ? (
        <ListSkeleton count={2} label="Loading" />
      ) : (
        <Body status={status} token={token} way={way} onWay={setWay} onCheck={setCheck} />
      )}
    </main>
  );
}

interface BodyProps {
  status: IdentityStatus | null;
  token: string;
  way: Way | null;
  onWay: (way: Way) => void;
  onCheck: (check: IdentityCheck | null) => void;
}

function Body({ status, token, way, onWay, onCheck }: BodyProps) {
  const check = status?.check ?? null;
  const standing = check ? <CurrentCheck token={token} check={check} onWithdrawn={() => onCheck(null)} /> : null;
  // Someone verified earlier can still remove their check while this is off.
  if (check && check.status !== "rejected") return standing;
  if (!status?.enabled) {
    return (
      <EmptyState Icon={ShieldCheck} title="ID checks aren't open yet">
        We&apos;ll tell you when they are. You don&apos;t need one to ask for help.
      </EmptyState>
    );
  }
  if (status.verification_level < 1) {
    return (
      <EmptyState Icon={ShieldCheck} title="Confirm your phone or email first">
        Enter the code we sent you, then come back here.
      </EmptyState>
    );
  }
  if (status.consent_version !== CONSENT_VERSION) {
    return (
      <EmptyState
        Icon={ShieldCheck}
        title="This page was updated"
        action={
          <button type="button" onClick={() => window.location.reload()}>
            Reload
          </button>
        }
      >
        Reload to see the latest version.
      </EmptyState>
    );
  }

  return (
    <>
      {standing}
      <fieldset className="idv-ways">
        <legend>Choose how</legend>
        {status.aadhaar_available ? (
          <label className="idv-way">
            <input type="radio" name="way" checked={way === "aadhaar"} onChange={() => onWay("aadhaar")} />
            <ScanQrCode size={24} aria-hidden="true" />
            <span>
              <strong>Aadhaar</strong>
              <span>Checked straight away from its QR code. Your file stays on this device.</span>
            </span>
          </label>
        ) : null}
        <label className="idv-way">
          <input type="radio" name="way" checked={way === "other"} onChange={() => onWay("other")} />
          <IdCard size={24} aria-hidden="true" />
          <span>
            <strong>Another ID</strong>
            <span>Driving licence, voter ID, passport or PAN. An admin checks a picture with the number covered.</span>
          </span>
        </label>
      </fieldset>
      {way === "aadhaar" ? <AadhaarForm token={token} onDone={onCheck} /> : null}
      {way === "other" ? <OtherIdForm token={token} onDone={onCheck} /> : null}
      <p className="idv-hint">
        Rather not? <Link href="/feed">Go back to the feed</Link>.
      </p>
    </>
  );
}
