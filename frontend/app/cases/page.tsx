"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert, RefreshCw, Users } from "lucide-react";

import { CaseCard } from "@/components/cases/case-card";
import { AuthRequired } from "@/components/ui/auth-required";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ListSkeleton } from "@/components/ui/skeleton";
import { listCases } from "@/lib/api/cases";
import { ApiError } from "@/lib/api/client";
import { plural } from "@/lib/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { CaseResponse, UserInfo } from "@/lib/types/api";

/** How many more each "Show more" asks for. */
const STEP = 20;
/** The most the API gives in one answer. */
const MOST = 500;

/** What the list holds for these roles, as `list_cases_for_user` picks it. */
function subtitleFor(roles: string[]): string {
  if (roles.includes("admin") || roles.includes("head_admin")) return "Every approved request. You see them all as an admin.";
  if (roles.includes("case_verifier")) return "Approved requests you asked for, are helping with, or verified.";
  return "Approved requests you asked for or are helping with.";
}

/**
 * Always one answer from the API, never pages put together. The latest activity comes first, so a case can
 * move while someone reads, and pages read at different times would repeat some and miss others.
 */
interface Loaded {
  items: CaseResponse[];
  /** How many were asked for. */
  count: number;
  hasNext: boolean;
}

export default function CasesPage() {
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);

  if (!hydrated) return null;
  if (!token || !user) return <AuthRequired />;
  // Keyed, so nobody sees the list of whoever was signed in before them.
  return <CaseList key={user.id} user={user} />;
}

function CaseList({ user }: { user: UserInfo }) {
  // null until the first cases have loaded.
  const [data, setData] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ text: string; count: number } | null>(null);

  const viewerId = user.id;

  // Goes up with every request. Answers to an older one are dropped.
  const round = useRef(0);

  /** Loads the `count` cases with the latest activity. What's shown stays until they're here. */
  const load = useCallback(
    async (count: number) => {
      // Read when needed: a sign-in renews every few minutes, and that must not start the list over.
      const { accessToken, user: current } = useAuthStore.getState();
      if (!accessToken || current?.id !== viewerId) return;
      const mine = ++round.current;
      setLoading(true);
      setError(null);
      try {
        const res = await listCases(accessToken, 1, count);
        if (mine !== round.current) return;
        setData({ items: res.items, count, hasNext: res.has_next });
      } catch (err) {
        if (mine !== round.current) return;
        setError({ text: err instanceof ApiError ? err.message : "We couldn't load your cases.", count });
      }
      setLoading(false);
    },
    [viewerId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(STEP);
  }, [load]);

  function refresh() {
    setData(null);
    void load(STEP);
  }

  return (
    <main className="page cases-page">
      <PageHeader
        title="Cases"
        subtitle={subtitleFor(user.roles)}
        actions={
          <button type="button" className="ghost btn-sm" onClick={refresh}>
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      {/* Always here, so a screen reader says when a longer list has arrived. */}
      <p className="sr-only" role="status">{data?.items.length ? `Showing ${plural(data.items.length, "case")}` : ""}</p>

      {data === null && !error ? <ListSkeleton label="Loading cases" /> : null}

      {data && data.items.length === 0 ? (
        <EmptyState
          Icon={Users}
          title="No cases yet"
          action={<Link href="/feed" className="btn-secondary">Browse open requests</Link>}
        >
          When a request you posted is approved, it becomes a case. You can follow its progress here.
        </EmptyState>
      ) : null}

      {data && data.items.length > 0 ? (
        <ul className="case-list" aria-label="Cases, latest activity first">
          {data.items.map((item) => (
            <li key={item.id}><CaseCard item={item} viewer={user} /></li>
          ))}
        </ul>
      ) : null}

      {error ? (
        <div className="notice notice--error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <p>{error.text}</p>
          <button type="button" className="ghost btn-sm" onClick={() => void load(error.count)}>Try again</button>
        </div>
      ) : data?.hasNext && data.count < MOST ? (
        // Not `disabled` while it loads: that would drop the keyboard's place in the page.
        <button
          type="button"
          className="ghost cases-page__more"
          aria-disabled={loading}
          onClick={() => { if (!loading) void load(data.count + STEP); }}
        >
          {loading ? "Loading…" : "Show more cases"}
        </button>
      ) : data?.hasNext ? (
        <p className="muted cases-page__more">These are the {MOST} cases with the latest activity.</p>
      ) : null}
    </main>
  );
}
