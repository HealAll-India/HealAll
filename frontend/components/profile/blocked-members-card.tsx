"use client";

import { useEffect, useState } from "react";

import { Avatar } from "@/components/ui/avatar";
import { ApiError } from "@/lib/api/client";
import { getPublicProfile, listBlockedUsers, unblockUser } from "@/lib/api/users";

interface Props {
  token: string;
}

interface BlockedMember {
  id: string;
  name: string;
  avatarUrl: string | null;
}

/**
 * The members you've blocked, with a way to unblock each one. Shown only when
 * the list isn't empty.
 */
export function BlockedMembersCard({ token }: Props) {
  const [members, setMembers] = useState<BlockedMember[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    listBlockedUsers(token)
      .then((rows) =>
        Promise.all(
          rows.map(async (row): Promise<BlockedMember> => {
            try {
              const p = await getPublicProfile(token, row.blocked_user_id);
              return { id: row.blocked_user_id, name: p.name, avatarUrl: p.avatar_url };
            } catch {
              return { id: row.blocked_user_id, name: "HealAll member", avatarUrl: null };
            }
          })
        )
      )
      .then((list) => {
        if (live) setMembers(list);
      })
      .catch(() => {
        // The list is a convenience; the rest of the profile still works without it.
      });
    return () => {
      live = false;
    };
  }, [token]);

  async function unblock(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await unblockUser(token, id);
      setMembers((list) => list.filter((m) => m.id !== id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn't unblock them. Try again.");
    } finally {
      setBusyId(null);
    }
  }

  if (members.length === 0) return null;

  return (
    <section className="card stack prof-section" aria-labelledby="prof-blocked-title">
      <h2 id="prof-blocked-title" className="prof-section__title">Blocked members</h2>
      <p className="prof-hint">They can&apos;t message you or offer you help.</p>
      <ul className="prof-blocked">
        {members.map((m) => (
          <li key={m.id} className="prof-blocked__row">
            <Avatar name={m.name} src={m.avatarUrl} />
            <span className="prof-blocked__name">{m.name}</span>
            <button type="button" className="ghost" onClick={() => unblock(m.id)} disabled={busyId === m.id}>
              {busyId === m.id ? "Unblocking…" : "Unblock"}
            </button>
          </li>
        ))}
      </ul>
      {error ? <p className="notice notice--error" role="alert">{error}</p> : null}
    </section>
  );
}
