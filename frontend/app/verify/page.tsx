"use client";

import Link from "next/link";
import { ChevronLeft, MapPin, Plus, RefreshCw, Users } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { AuthRequired } from "@/components/ui/auth-required";
import { MapPicker } from "@/components/ui/map-picker";
import { CategoryBadge, UrgencyBadge } from "@/components/ui/post-badges";
import { VerifiedBadge } from "@/components/ui/verified-badge";
import { ApiError } from "@/lib/api/client";
import {
  CommunityVoteItem,
  VoteDecision,
  castCommunityVote,
  getCommunityQueue,
} from "@/lib/api/community-verification";
import { getMyPosts } from "@/lib/api/posts";
import type { PostSummary } from "@/lib/types/api";
import { placeLine } from "@/lib/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";

const DECISION_LABEL: Record<VoteDecision, { label: string; className: string }> = {
  approve: { label: "Approve", className: "verify-vote verify-vote--approve" },
  needs_info: { label: "Ask for details", className: "ghost verify-vote" },
  reject: { label: "Reject", className: "ghost verify-vote verify-vote--reject" },
};

export default function CommunityVerifyPage() {
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  const sessionUser = useAuthStore((s) => s.user);

  const [items, setItems] = useState<CommunityVoteItem[]>([]);
  const [threshold, setThreshold] = useState<number>(3);
  const [total, setTotal] = useState<number>(0);
  const [ownPending, setOwnPending] = useState<number>(0);
  const [ownPendingPosts, setOwnPendingPosts] = useState<PostSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyPost, setBusyPost] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [flash, setFlash] = useState<string | null>(null);
  const queueRequestIdRef = useRef(0);

  const needsInvite = sessionUser?.needs_invite === true;
  const voterLevel = needsInvite ? 0 : sessionUser?.verification_level ?? 0;

  const loadQueue = useCallback(async () => {
    // Backend rejects sub-L1 voters with 403. Don't fire a guaranteed-401/403
    // request just to surface the same gate the UI already shows. Also reset
    // any previously-fetched queue so an in-session auth/level downgrade
    // can't leave stale cards visible to an ineligible user.
    // Bump request id up-front; any earlier in-flight response will be
    // ignored when it lands. Guards against an auth/level downgrade racing
    // with a previously-issued request that would otherwise repopulate the
    // queue with now-protected data.
    const requestId = ++queueRequestIdRef.current;
    if (!token || voterLevel < 1) {
      setItems([]);
      setTotal(0);
      setOwnPending(0);
      setOwnPendingPosts([]);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    // Clear stale ownPending up-front so a fast empty queue doesn't show
    // the previous count while getMyPosts is still in flight.
    setOwnPending(0);
    setOwnPendingPosts([]);
    try {
      // Fire the own-pending lookup in parallel but DON'T block queue
      // rendering on it. If getMyPosts stalls or errors, the queue still
      // appears immediately; ownPending updates whenever (if) it lands.
      const myPostsPromise = getMyPosts(token)
        .then((res) => res.items)
        .catch(() => null);

      const data = await getCommunityQueue(token);
      if (requestId !== queueRequestIdRef.current) return;
      setItems(data.items);
      setTotal(data.total);
      setThreshold(data.threshold);

      // Don't await this — let queue render finish without it. ownPending
      // updates whenever (if) the auxiliary call settles.
      void myPostsPromise.then((myPostsItems) => {
        if (requestId !== queueRequestIdRef.current) return;
        if (myPostsItems) {
          const pendingStatuses = new Set(["submitted", "needs_info"]);
          const pending = myPostsItems.filter((p) => pendingStatuses.has(p.status));
          setOwnPending(pending.length);
          setOwnPendingPosts(pending);
        } else {
          setOwnPending(0);
          setOwnPendingPosts([]);
        }
      });
    } catch (err) {
      if (requestId !== queueRequestIdRef.current) return;
      setError(err instanceof ApiError ? err.message : "Failed to load community queue");
    } finally {
      if (requestId === queueRequestIdRef.current) setLoading(false);
    }
  }, [token, voterLevel]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  async function handleVote(item: CommunityVoteItem, decision: VoteDecision) {
    if (!token) return;
    setBusyPost(item.post_id);
    setError(null);
    setFlash(null);
    try {
      const result = await castCommunityVote(token, item.post_id, decision, reasons[item.post_id]);
      if (result.promoted_to_active) {
        setFlash(`"${item.title}" is now live in the feed. Thanks for verifying!`);
      } else {
        setFlash(
          decision === "approve"
            ? `Thanks, your vote is in. "${item.title}" has ${result.votes.approve} of ${result.votes.threshold} approvals.`
            : "Thanks, your vote is in. The team sees it with the request.",
        );
      }
      // Remove the post the user just voted on from the local list.
      setItems((prev) => prev.filter((i) => i.post_id !== item.post_id));
      setTotal((t) => Math.max(0, t - 1));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Vote failed");
    } finally {
      setBusyPost(null);
    }
  }

  if (!hydrated) return null;
  if (!token) return <AuthRequired />;

  const canVote = voterLevel >= 1;

  return (
    <main className="page">
      <section className="verify-head stack">
        <div className="row verify-header-row">
          <h1 className="verify-title">Verify requests</h1>
          {canVote && (
            <button
              type="button"
              className="icon-btn icon-btn--outline"
              onClick={() => void loadQueue()}
              disabled={loading}
              aria-label="Refresh the list of requests to verify"
            >
              <RefreshCw size={18} className={loading ? "spin" : undefined} aria-hidden="true" />
            </button>
          )}
        </div>
        <p className="muted verify-subtitle">
          New requests go live once {threshold} verified members approve them. Check that each one is real, clear and safe.
        </p>
        {canVote && total > 0 && (
          <p className="muted verify-subtitle">
            {total} post{total === 1 ? "" : "s"} waiting for your review.
          </p>
        )}
        {needsInvite ? (
          <p className="error verify-subtitle">
            You need an invite code to check requests. <Link href="/profile#invite-code">Add yours</Link>
          </p>
        ) : !canVote && (
          <p className="error verify-subtitle">
            Only verified members can vote.{" "}
            <Link href="/profile" className="feed-pending-banner__link">
              Confirm your email
            </Link>{" "}
            with a one-time code to start voting.
          </p>
        )}
      </section>

      {flash && <p className="notice notice--success" role="status" aria-live="polite">{flash}</p>}
      {error && <p className="notice notice--error" role="alert" aria-live="assertive">{error}</p>}

      {loading && items.length === 0 && (
        <section className="card"><p className="muted">Loading…</p></section>
      )}

      {canVote && !loading && !error && items.length === 0 && (
        <section className="card stack">
          <p className="muted post-loc-meta">
            <strong>Nothing to review right now.</strong>
          </p>
          {ownPending > 0 ? (
            <p className="muted post-loc-meta">
              You have <strong>{ownPending} of your own post{ownPending === 1 ? "" : "s"}</strong>{" "}
              awaiting peer review. You can&apos;t vote on your own submissions, so they
              don&apos;t appear here. Other verified members will review them shortly.
            </p>
          ) : (
            <p className="muted post-loc-meta">
              Either there are no submitted posts pending, or you&apos;ve already voted on
              (or authored) every available post. New requests appear here as members
              submit them. Check back soon, or tap Refresh.
            </p>
          )}
          <div className="row">
            <Link href="/feed" className="btn-ghost btn-sm"><ChevronLeft size={16} aria-hidden="true" /> Feed</Link>
            <Link href="/posts/new" className="btn-ghost btn-sm"><Plus size={16} aria-hidden="true" /> Ask for help</Link>
          </div>
        </section>
      )}

      {canVote && items.map((item) => {
        const hasMap = item.latitude != null && item.longitude != null;
        const approveCount = item.votes.approve;
        return (
          <section key={item.post_id} className="card stack verify-item">
            <div className="row verify-item__header">
              <div className="verify-item__body-col">
                <div className="feed-card__top">
                  <UrgencyBadge urgency={item.urgency} />
                  <CategoryBadge category={item.category} />
                  <span className="verify-count">{approveCount} of {item.votes.threshold} approvals</span>
                </div>
                <h2 className="verify-title verify-item__title-lg">{item.title}</h2>
                <p className="verify-item__meta">
                  {item.author.name} <VerifiedBadge level={item.author.verification_level} />
                </p>
              </div>
            </div>

            <p className="verify-item__body">
              {item.description}
            </p>

            <div className="verify-item__loc meta-row__item">
              <MapPin size={16} aria-hidden="true" /> {item.address ? `${item.address} · ` : ""}{placeLine(item)}
              {item.pincode ? ` · ${item.pincode}` : ""}
            </div>
            {item.for_someone_else ? (
              <div className="verify-item__loc meta-row__item">
                <Users size={16} aria-hidden="true" /> {item.author.name} is asking for someone else and is the contact
              </div>
            ) : null}

            {hasMap && (
              <MapPicker
                latitude={item.latitude ?? null}
                longitude={item.longitude ?? null}
                onChange={() => { /* read-only */ }}
                readOnly
                height={200}
              />
            )}

            <label className="verify-note-label">
              Optional note for the author
              <input
                value={reasons[item.post_id] ?? ""}
                onChange={(e) => setReasons((r) => ({ ...r, [item.post_id]: e.target.value }))}
                placeholder="For example: please add the hospital name"
                maxLength={500}
              />
            </label>

            <div className="row verify-item__actions">
              {(Object.keys(DECISION_LABEL) as VoteDecision[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={!canVote || busyPost === item.post_id}
                  onClick={() => handleVote(item, d)}
                  className={DECISION_LABEL[d].className}
                >
                  {busyPost === item.post_id ? "…" : DECISION_LABEL[d].label}
                </button>
              ))}
            </div>
          </section>
        );
      })}

      {canVote && ownPendingPosts.length > 0 && (
        <section className="card stack">
          <h2 className="verify-title verify-own-title">
            Your posts awaiting peer review
          </h2>
          <p className="muted verify-subtitle">
            You can&apos;t vote on your own posts. They&apos;re shown here so you can follow them.
            Other verified members will review them shortly.
          </p>
          {ownPendingPosts.map((p) => (
            <article key={p.id} className="card stack verify-item verify-own-item">
              <div className="row verify-item__header">
                <div className="verify-item__body-col">
                  <h3 className="verify-title verify-item__title-lg">
                    <Link href={`/posts/${p.id}`} className="verify-own-link">{p.title}</Link>
                  </h3>
                  <p className="muted verify-item__meta">
                    {p.category.replace(/_/g, " ")} · {p.urgency} · {p.city}
                    {p.pincode ? ` · ${p.pincode}` : ""}
                  </p>
                </div>
                <span className="badge">{p.status.replace(/_/g, " ")}</span>
              </div>
              <p className="verify-item__body">{p.description}</p>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
