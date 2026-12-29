"use client";

import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck, RefreshCw } from "lucide-react";

import { IdentityReviewCard } from "@/components/admin/identity-review-card";
import { StaffOnly } from "@/components/admin/staff-only";
import { canOpenStaffPage } from "@/components/layout/nav-config";
import { AuthRequired } from "@/components/ui/auth-required";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ListSkeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/client";
import { getIdentityQueue, type IdentityQueueItem } from "@/lib/api/identity";
import { plural } from "@/lib/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";

const NO_ROLES: readonly string[] = [];

export default function IdentityAdminPage() {
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  const roles = useAuthStore((s) => s.user?.roles) ?? NO_ROLES;
  // Same roles as the dashboard: admins and head admins.
  const allowed = canOpenStaffPage("/admin/dashboard", roles);
  const [queue, setQueue] = useState<{ items: IdentityQueueItem[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    if (!token || !allowed) return;
    let live = true;
    getIdentityQueue(token)
      .then((loaded) => {
        if (!live) return;
        setQueue(loaded);
        setError(null);
      })
      .catch((err) => {
        if (live) setError(err instanceof ApiError ? err.message : "We couldn't load the queue.");
      });
    return () => {
      live = false;
    };
  }, [token, allowed, reloads]);

  const reload = () => setReloads((n) => n + 1);

  if (!hydrated) return null;
  if (!token) return <AuthRequired />;

  return (
    <main className="page admin-page">
      <PageHeader
        title="ID checks"
        subtitle={
          queue && queue.total > 0
            ? `${plural(queue.total, "ID")} waiting, oldest first. Each opening is recorded.`
            : "IDs that members sent for checking."
        }
        actions={
          allowed ? (
            <button type="button" className="ghost btn-sm" onClick={reload}>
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
          {done ? (
            <div className="notice notice--success" role="status">
              <CircleCheck size={18} aria-hidden="true" />
              <p>{done}</p>
            </div>
          ) : null}
          {error ? (
            <div className="notice notice--error" role="alert">
              <CircleAlert size={18} aria-hidden="true" />
              <p>{error}</p>
            </div>
          ) : queue === null ? (
            <ListSkeleton count={2} label="Loading the queue" />
          ) : queue.items.length === 0 ? (
            <EmptyState Icon={CircleCheck} title="All caught up">
              No IDs are waiting.
            </EmptyState>
          ) : (
            <ul className="queue-list">
              {queue.items.map((item) => (
                <li key={item.check_id}>
                  <IdentityReviewCard
                    item={item}
                    token={token}
                    onDecided={(message) => {
                      setDone(message);
                      reload();
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </main>
  );
}
