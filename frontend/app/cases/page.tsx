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
}

export default function CasesPage() {
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);

  if (!hydrated) return null;
  if (!token || !user) return <AuthRequired />;
  // Keyed, so nobody sees the list of whoever was signed in before them.
  return <CaseList key={user.id} token={token} user={user} />;
}

function CaseList({ token, user }: { token: string; user: UserInfo }) {
  // null until the first page has loaded.
  const [data, setData] = useState<Loaded | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<{ text: string; page: number } | null>(null);

  // Goes up with every fresh start. Answers to an older one are dropped.
  const round = useRef(0);

  const loadPage = useCallback(
    async (page: number) => {
      if (page === 1) {
        round.current += 1;
        setLoadingMore(false);
      }
      const mine = round.current;
      try {
        const res = await listCases(token, page, PER_PAGE);
        if (mine !== round.current) return;
        setError(null);
        setData((prev) => {
          if (page === 1 || prev === null) return { items: res.items, page, hasNext: res.has_next };
          // A case that moved between pages while reading must not show twice.
          const seen = new Set(prev.items.map((c) => c.id));
          return { items: [...prev.items, ...res.items.filter((c) => !seen.has(c.id))], page, hasNext: res.has_next };
        });
      } catch (err) {
        if (mine !== round.current) return;
        setError({ text: err instanceof ApiError ? err.message : "We couldn't load your cases.", page });
      }
    },
    [token],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadPage(1);
  }, [loadPage]);

  async function loadMore() {
    if (!data?.hasNext || loadingMore) return;
    const mine = round.current;
    setLoadingMore(true);
    await loadPage(data.page + 1);
    if (mine === round.current) setLoadingMore(false);
  }

  function retry() {
    if (error && error.page > 1) {
      setError(null);
      void loadMore();
    } else {
      refresh();
    }
  }

  function refresh() {
    setError(null);
    setData(null);
    void loadPage(1);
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
        <button type="button" className="ghost cases-page__more" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? "Loading…" : "Show more cases"}
        </button>
      ) : null}
    </main>
  );
}
