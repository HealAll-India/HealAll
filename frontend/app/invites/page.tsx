"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { CircleAlert, Copy, Plus, RefreshCw, Ticket } from "lucide-react";

import { SignupModeCard } from "@/components/admin/signup-mode-card";
import { StaffOnly } from "@/components/admin/staff-only";
import { canOpenStaffPage } from "@/components/layout/nav-config";
import { AuthRequired } from "@/components/ui/auth-required";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/client";
import { createInvite, listInvites, revokeInvite } from "@/lib/api/invites";
import { inviteLink } from "@/lib/invite-link";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { InviteCodeResponse } from "@/lib/types/api";

const NO_ROLES: readonly string[] = [];

function formatDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** Why a code can't be used, in words: used up, expired, or revoked. */
function inviteState(invite: InviteCodeResponse, now = Date.now()): { label: string; tone: string } {
  if (invite.is_available) return { label: "Active", tone: "success" };
  if (invite.use_count >= invite.max_uses) return { label: "Used up", tone: "neutral" };
  if (new Date(invite.expires_at).getTime() <= now) return { label: "Expired", tone: "neutral" };
  return { label: "Revoked", tone: "danger" };
}

function CopyButton({ code, link = false }: { code: string; link?: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link ? inviteLink(code) : code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button
      type="button"
      className="ghost btn-sm"
      onClick={() => void copy()}
      aria-label={link ? `Copy sign-up link for ${code}` : `Copy invite code ${code}`}
    >
      <Copy size={16} aria-hidden="true" />
      {copied ? "Copied" : link ? "Copy link" : "Copy"}
    </button>
  );
}

function InviteCard({ invite, onRevoke }: { invite: InviteCodeResponse; onRevoke: (id: string) => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const state = inviteState(invite);
  return (
    <li className="invite-card">
      <div className="invite-card__head">
        <code className="invite-card__code">{invite.code}</code>
        <span className={`mod-badge mod-tone--${state.tone}`}>{state.label}</span>
      </div>
      <p className="invite-card__meta">
        Used {invite.use_count} of {invite.max_uses} · Expires {formatDay(invite.expires_at)}
      </p>
      <div className="invite-card__actions">
        {invite.is_available ? <CopyButton code={invite.code} /> : null}
        {invite.is_available ? <CopyButton code={invite.code} link /> : null}
        {invite.is_available && !confirming ? (
          <button type="button" className="ghost btn-sm" onClick={() => setConfirming(true)}>
            Revoke
          </button>
        ) : null}
        {confirming ? (
          <>
            <button
              type="button"
              className="danger btn-sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await onRevoke(invite.id);
                setBusy(false);
                setConfirming(false);
              }}
            >
              Yes, revoke
            </button>
            <button type="button" className="ghost btn-sm" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </>
        ) : null}
      </div>
    </li>
  );
}

export default function InvitesPage() {
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  const roles = useAuthStore((s) => s.user?.roles) ?? NO_ROLES;
  const allowed = canOpenStaffPage("/invites", roles);

  const [invites, setInvites] = useState<InviteCodeResponse[] | null>(null);
  const [maxUses, setMaxUses] = useState(1);
  const [expiresInDays, setExpiresInDays] = useState(30);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setError(null);
    try {
      setInvites(await listInvites(token, 50, 0));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn't load the invite codes.");
    }
  }, [token]);

  useEffect(() => {
    if (token && allowed) void load();
  }, [token, allowed, load]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setCreating(true);
    setError(null);
    setCreated(null);
    try {
      const invite = await createInvite(token, maxUses, expiresInDays);
      setCreated(invite.code);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn't create the code.");
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(id: string) {
    if (!token) return;
    setError(null);
    try {
      await revokeInvite(token, id);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn't revoke the code.");
    }
  }

  if (!hydrated) return null;
  if (!token) return <AuthRequired />;

  return (
    <main className="page admin-page">
      <PageHeader
        title="Invites"
        subtitle="Choose who can join, and create codes for new members."
        actions={
          allowed ? (
            <button type="button" className="ghost btn-sm" onClick={() => void load()}>
              <RefreshCw size={16} aria-hidden="true" />
              Refresh
            </button>
          ) : null
        }
      />

      {!allowed ? (
        <StaffOnly who="admins" />
      ) : (
        <div className="admin-sections">
          <SignupModeCard canChange={roles.includes("head_admin")} />

          <form className="invite-form" onSubmit={handleCreate}>
            <label>
              Number of uses
              <input type="number" min={1} max={1000} value={maxUses} onChange={(e) => setMaxUses(Number(e.target.value))} />
            </label>
            <label>
              Expires after (days)
              <input type="number" min={1} max={365} value={expiresInDays} onChange={(e) => setExpiresInDays(Number(e.target.value))} />
            </label>
            <button type="submit" className="btn-primary" disabled={creating}>
              <Plus size={18} aria-hidden="true" />
              {creating ? "Creating…" : "Create code"}
            </button>
          </form>

          {created ? (
            <div className="notice notice--success" role="status">
              <p>
                New code <code className="invite-card__code">{created}</code> is ready to share.
              </p>
              <CopyButton code={created} />
              <CopyButton code={created} link />
            </div>
          ) : null}

          {error ? (
            <div className="notice notice--error" role="alert">
              <CircleAlert size={18} aria-hidden="true" />
              <p>{error}</p>
              <button type="button" className="ghost btn-sm" onClick={() => void load()}>
                Try again
              </button>
            </div>
          ) : null}

          {invites === null && !error ? (
            <div role="status" aria-live="polite" className="invite-list">
              <span className="sr-only">Loading invite codes…</span>
              <Skeleton width="100%" />
              <Skeleton width="100%" />
            </div>
          ) : invites && invites.length === 0 ? (
            <EmptyState Icon={Ticket} title="No invite codes yet">
              Create one above and share it with the person you&apos;re inviting.
            </EmptyState>
          ) : invites ? (
            <ul className="invite-list">
              {invites.map((invite) => (
                <InviteCard key={invite.id} invite={invite} onRevoke={handleRevoke} />
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </main>
  );
}
