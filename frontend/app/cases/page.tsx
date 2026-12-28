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
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { CaseResponse, UserInfo } from "@/lib/types/api";

const PER_PAGE = 20;

/** What the list holds for these roles, as `list_cases_for_user` picks it. */
function subtitleFor(roles: string[]): string {
  if (roles.includes("admin") || roles.includes("head_admin")) return "Every approved request. You see them all as an admin.";
  if (roles.includes("case_verifier")) return "Approved requests you asked for, are helping with, or verified.";
  return "Approved requests you asked for or are helping with.";
}

interface Loaded {
  items: CaseResponse[];
  page: number;
  hasNext: boolean;
  /** How many there were on every page together, when the last one was read. */
  total: number;
}

/** Each case once, where it first shows. */
function unique(items: CaseResponse[]): CaseResponse[] {
  return [...new Map(items.map((c) => [c.id, c])).values()];
}

/** Reads the first page, or the one after `shown` and adds it. */
async function readNext(token: string, shown: Loaded | null): Promise<Loaded> {
  const page = shown ? shown.page + 1 : 1;
  const res = await listCases(token, page, PER_PAGE);
  const items = unique([...(shown?.items ?? []), ...res.items]);
  // The latest activity comes first, so a case can move up, or leave the list, while someone reads.
  // That shifts the pages: one case comes twice or the total changes, and another may have slipped past.
  const shifted = shown && (items.length < shown.items.length + res.items.length || res.total !== shown.total);
  if (!shifted) return { items, page, hasNext: res.has_next, total: res.total };

  const pages = await Promise.all(Array.from({ length: page }, (_, i) => listCases(token, i + 1, PER_PAGE)));
  const last = pages[page - 1];
  return { items: unique(pages.flatMap((p) => p.items)), page, hasNext: last.has_next, total: last.total };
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
  // null until the first page has loaded.
  const [data, setData] = useState<Loaded | null>(null);
  // Any page. One at a time, so "Show more" can't count on from a list that's being replaced.
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ text: string; page: number } | null>(null);

  const viewerId = user.id;

  // Goes up with every fresh start. Answers to an older one are dropped.
  const round = useRef(0);

  /** Starts the list over, or adds the page after `shown`. */
  const loadNext = useCallback(
    async (shown: Loaded | null) => {
      // Read when needed: a sign-in renews every few minutes, and that must not start the list over.
      const { accessToken, user: current } = useAuthStore.getState();
      if (!accessToken || current?.id !== viewerId) return;
      if (!shown) round.current += 1;
      const mine = round.current;
      setLoading(true);
      try {
        const next = await readNext(accessToken, shown);
        if (mine !== round.current) return;
        setError(null);
        setData(next);
      } catch (err) {
        if (mine !== round.current) return;
        setError({ text: err instanceof ApiError ? err.message : "We couldn't load your cases.", page: shown ? shown.page + 1 : 1 });
      }
      setLoading(false);
    },
    [viewerId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadNext(null);
  }, [loadNext]);

  function loadMore() {
    if (data?.hasNext && !loading) void loadNext(data);
  }

  function retry() {
    if (error && error.page > 1) {
      setError(null);
      loadMore();
    } else {
      refresh();
    }
  }

  function refresh() {
    setError(null);
    setData(null);
    void loadNext(null);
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
          <button type="button" className="ghost btn-sm" onClick={retry}>Try again</button>
        </div>
      ) : data?.hasNext ? (
        <button type="button" className="ghost cases-page__more" onClick={loadMore} disabled={loading}>
          {loading ? "Loading…" : "Show more cases"}
        </button>
      ) : null}
    </main>
  );
}
