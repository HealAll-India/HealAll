"use client";

import Link from "next/link";
import { useId, useState } from "react";

import { ApiError } from "@/lib/api/client";
import { addInvite } from "@/lib/api/users";
import { useAuthStore } from "@/lib/stores/auth-store";

/** Adds an invite code to an account made without one, and opens up the rest of the site for this session. */
export function InviteCodeForm({ token, onAdded }: { token: string; onAdded?: () => void | Promise<void> }) {
  const id = useId();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function added() {
    const { user, updateSession } = useAuthStore.getState();
    if (user) updateSession({ ...user, needs_invite: false });
    await onAdded?.();
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await addInvite(token, code.trim());
      await added();
    } catch (err) {
      // 409: added already, on another phone or by a second tap.
      if (err instanceof ApiError && err.status === 409) await added();
      else setError(err instanceof ApiError ? err.message : "We couldn't add your code. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={add}>
      <label htmlFor={id}>Invite code</label>
      <input
        id={id}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="HEAL-XXXXXXXX"
        autoComplete="off"
        autoCapitalize="characters"
        minLength={5}
        maxLength={20}
        aria-describedby={`${id}-hint`}
        aria-invalid={error ? true : undefined}
        required
      />
      <p id={`${id}-hint`} className="pd-muted">
        No code? Ask the HealAll team in <Link href="/community">our community</Link>.
      </p>
      {error ? <p className="notice notice--error" role="alert">{error}</p> : null}
      <button type="submit" className="btn-secondary" disabled={busy || code.trim().length < 5}>
        {busy ? "Adding…" : "Add code"}
      </button>
    </form>
  );
}
