"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ChevronRight, CircleAlert, FolderOpen, HandHelping, MapPin, RefreshCw } from "lucide-react";

import { CategoryBadge, UrgencyBadge } from "@/components/ui/post-badges";
import { AuthRequired } from "@/components/ui/auth-required";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { listCases } from "@/lib/api/cases";
import { ApiError } from "@/lib/api/client";
import { plural } from "@/lib/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { CaseResponse } from "@/lib/types/api";
import { caseStatusMeta } from "@/lib/ui/post-meta";

const PER_PAGE = 20;

function CaseCard({ item, meId }: { item: CaseResponse; meId?: string }) {
  const status = caseStatusMeta(item.status);
  const StatusIcon = status.Icon;
  const mine = meId !== undefined && item.owner?.id === meId;
  return (
    <li>
      <Link href={`/cases/${item.id}`} className="case-row">
        <span className="case-row__main">
          <span className="case-row__badges">
            <span className={`mod-badge mod-tone--${status.tone}`}>
              <StatusIcon size={14} aria-hidden="true" />
              {status.label}
            </span>
            <CategoryBadge category={item.post.category} />
            <UrgencyBadge urgency={item.post.urgency} />
          </span>
          <span className="case-row__title">{item.post.title}</span>
          <span className="case-row__meta">
            <span>
              <MapPin size={14} aria-hidden="true" /> {item.post.city}
            </span>
            <span>
              <HandHelping size={14} aria-hidden="true" /> {item.helper_count} {plural(item.helper_count, "helper")}
            </span>
            <span>{mine ? "Your request" : item.owner ? `Asked by ${item.owner.name}` : null}</span>
          </span>
        </span>
        <ChevronRight className="case-row__chevron" size={20} aria-hidden="true" />
      </Link>
    </li>
  );
}

export default function CasesPage() {
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  const meId = useAuthStore((s) => s.user?.id);

  const [items, setItems] = useState<CaseResponse[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (nextPage: number) => {
      if (!token) return;
      setError(null);
      try {
        const res = await listCases(token, nextPage, PER_PAGE);
        setItems((prev) => (nextPage === 1 || !prev ? res.items : [...prev, ...res.items]));
        setTotal(res.total);
        setHasNext(res.has_next);
        setPage(nextPage);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "We couldn't load your cases.");
      }
    },
    [token],
  );

  useEffect(() => {
    // Initial fetch; load() sets state after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (token) void load(1);
  }, [token, load]);

  if (!hydrated) return null;
  if (!token) return <AuthRequired />;

  function refresh() {
    setItems(null);
    void load(1);
  }

  return (
    <main className="page">
      <PageHeader
        title="Cases"
        subtitle={
          items && total > 0
            ? `${total} ${plural(total, "case")} you're part of, as the person asking or as a helper.`
            : "Requests you asked for or are helping with."
        }
        actions={
          <button type="button" className="ghost btn-sm" onClick={refresh}>
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      {error ? (
        <div className="notice notice--error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <p>{error}</p>
          <button type="button" className="ghost btn-sm" onClick={refresh}>
            Try again
          </button>
        </div>
      ) : items === null ? (
        <div role="status" aria-live="polite" className="case-list">
          <span className="sr-only">Loading your cases…</span>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} width="100%" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          Icon={FolderOpen}
          title="No cases yet"
          action={
            <Link href="/feed" className="btn-secondary">
              Browse requests
            </Link>
          }
        >
          A case opens when a request goes live. Offer help on a request in the feed and it shows up here.
        </EmptyState>
      ) : (
        <>
          <ul className="case-list">
            {items.map((item) => (
              <CaseCard key={item.id} item={item} meId={meId} />
            ))}
          </ul>
          {hasNext ? (
            <button
              type="button"
              className="ghost case-list__more"
              disabled={loadingMore}
              onClick={async () => {
                setLoadingMore(true);
                await load(page + 1);
                setLoadingMore(false);
              }}
            >
              {loadingMore ? "Loading…" : "Show more"}
            </button>
          ) : null}
        </>
      )}
    </main>
  );
}
