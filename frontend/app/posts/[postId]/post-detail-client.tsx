"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronLeft, Clock, FileText, Info, MapPin, MessageCircle, Navigation, Ban, Users } from "lucide-react";

import { JoinCase } from "@/components/posts/join-case";
import { PostComments } from "@/components/posts/post-comments";
import { PublicPostView } from "@/components/posts/public-post-view";
import { ReportPost } from "@/components/posts/report-post";
import { Avatar } from "@/components/ui/avatar";
import { MapPicker } from "@/components/ui/map-picker";
import { CategoryBadge, UrgencyBadge } from "@/components/ui/post-badges";
import { ShareButton } from "@/components/ui/share-button";
import { Skeleton } from "@/components/ui/skeleton";
import { VerifiedBadge } from "@/components/ui/verified-badge";
import { createComment, listComments } from "@/lib/api/comments";
import { ApiError } from "@/lib/api/client";
import { requestConsent } from "@/lib/api/messages";
import { getPost, removeSociety } from "@/lib/api/posts";
import { placeLine, relativeTime } from "@/lib/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import { onBehalfLabel } from "@/lib/ui/on-behalf-of";
import type { CommentResponse, PostResponse } from "@/lib/types/api";

const PENDING: Record<string, { Icon: typeof Clock; title: string; body: string }> = {
  submitted: {
    Icon: Clock,
    title: "Waiting for community verification",
    body: "Only you and verifiers can see this request for now. Once enough verified members approve it, it shows in the feed and comments open.",
  },
  needs_info: {
    Icon: Info,
    title: "A verifier asked for more details",
    body: "Edit your request to add them, then send it again.",
  },
  draft: {
    Icon: FileText,
    title: "Draft, not sent yet",
    body: "This request is saved as a draft. Send it from the edit screen to start verification.",
  },
  rejected: {
    Icon: Ban,
    title: "Not approved by moderators",
    body: "If you think this was a mistake, write to hello@healallindia.com.",
  },
};

const CHILD_PENDING =
  "Only you and the HealAll team can see this request for now. The team checks requests for a child, then it shows in the feed.";

const NO_CODE_PENDING =
  "Only you and the HealAll team can see this request for now. The team checks it, then it shows in the feed.";

/** Requests the members don't vote on. */
function teamChecks(post: PostResponse, needsInvite: boolean): boolean {
  return post.on_behalf_of === "child" || needsInvite;
}

function submittedText(post: PostResponse, needsInvite: boolean): string {
  if (post.on_behalf_of === "child") return CHILD_PENDING;
  return needsInvite ? NO_CODE_PENDING : PENDING.submitted.body;
}

export default function PostDetailClient() {
  const params = useParams<{ postId: string }>();
  const postId = params.postId;
  const hydrated = useHydrated();
  const token = useAuthStore((state) => state.accessToken);
  const viewerId = useAuthStore((state) => state.user?.id);
  const needsInvite = useAuthStore((state) => state.user?.needs_invite === true);

  const [post, setPost] = useState<PostResponse | null>(null);
  const [comments, setComments] = useState<CommentResponse[] | null>([]);
  const [offer, setOffer] = useState<"idle" | "sending" | "sent">("idle");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Monotonic request token so a slow earlier load cannot overwrite the
  // results of a newer postId / token. Compared inside the async load
  // before every setter; mismatched seq → drop the result on the floor.
  const requestSeq = useRef(0);

  // The member and post on screen, so a renewed token doesn't count as a new view.
  const shownView = useRef<string | null>(null);

  // Route-scoped token bumped on every postId/member change. Mutation
  // handlers (comment / report / DM-consent) capture the current value
  // before their await and bail out on commit if the user navigated
  // away in-flight — otherwise a stale handler can paint post A's
  // success banner on post B or append a comment to the wrong thread.
  const viewSeq = useRef(0);

  // The view whose comments are on screen. If reading them again fails, they stay.
  const threadOf = useRef(0);

  async function loadData() {
    // Not the token of this render: an action that started before the sign-in renewed calls this too.
    const latest = useAuthStore.getState().accessToken;
    if (!latest) {
      return;
    }

    const seq = ++requestSeq.current;

    setLoading(true);
    setError(null);

    try {
      // Use allSettled so a failing comments fetch can't blank the page.
      // Comments endpoint 404s on non-ACTIVE posts (draft / submitted /
      // needs_info / rejected) — but the author is still entitled to view
      // their own post in those states, so we must surface the post even
      // when the comments call rejects.
      const [postSettled, commentsSettled] = await Promise.allSettled([
        getPost(latest, postId),
        listComments(latest, postId),
      ]);

      if (seq !== requestSeq.current) {
        // A newer load has been kicked off; drop this result.
        return;
      }

      if (postSettled.status === "fulfilled") {
        setPost(postSettled.value);
      } else {
        const err = postSettled.reason;
        setError(err instanceof ApiError ? err.message : "Failed to load post");
      }

      // Comments endpoint 404s on non-ACTIVE posts by design. Swallow
      // failures only for those statuses; on ACTIVE / RESOLVED posts a
      // failed comments fetch is a real error (timeout / 500 / auth)
      // and must surface so it isn't mistaken for "No comments yet."
      const commentsExpectedToWork =
        postSettled.status === "fulfilled" &&
        (postSettled.value.status === "active" || postSettled.value.status === "resolved");

      if (commentsSettled.status === "fulfilled") {
        threadOf.current = viewSeq.current;
        setComments(commentsSettled.value);
      } else if (commentsExpectedToWork && threadOf.current !== viewSeq.current) {
        const err = commentsSettled.reason;
        setError(err instanceof ApiError ? err.message : "Failed to load comments");
        // null distinguishes "load failed" from "load succeeded with zero
        // comments" so the render layer doesn't show a fake empty thread.
        setComments(null);
      } else if (postSettled.status === "fulfilled" && !commentsExpectedToWork) {
        setComments([]);
      }
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    const view = `${viewerId}/${postId}`;
    if (shownView.current !== view) {
      shownView.current = view;
      // Bump the route token so any mutation handler from the previous
      // post drops its result on commit instead of poisoning this view.
      viewSeq.current += 1;
      // Clear stale state immediately on a new post or member so we never
      // paint the previous post's body, flash banner, or draft into the
      // new view. A renewed token alone clears nothing: that happens in the
      // middle of an action, and would drop its answer.
      setPost(null);
      setComments([]);
      setError(null);
      setMessage(null);
      setOffer("idle");
    }
    if (token) {
      void loadData();
    }
    return () => {
      // Invalidate any in-flight load when the effect tears down.
      requestSeq.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, viewerId, postId]);

  async function handleCreateComment(body: string): Promise<boolean> {
    if (!token) return false;
    const view = viewSeq.current;
    setError(null);
    try {
      const created = await createComment(token, postId, body);
      if (view !== viewSeq.current) return false;
      if (comments === null) {
        // Comments were in a load-failed state; a single append would
        // hide all the existing ones we couldn't fetch. Re-load instead.
        await loadData();
        return true;
      }
      setComments((prev) => prev && [...prev.filter((c) => c.id !== created.id), created]);
      // A renewed sign-in reads the thread again meanwhile, maybe from before this comment.
      void loadData();
      return true;
    } catch (err) {
      if (view !== viewSeq.current) return false;
      setError(err instanceof ApiError ? err.message : "We couldn't post your comment. Try again.");
      return false;
    }
  }

  async function handleRemoveSociety() {
    if (!token) return;
    const view = viewSeq.current;
    setError(null);
    setMessage(null);
    try {
      const updated = await removeSociety(token, postId);
      if (view !== viewSeq.current) return;
      setPost(updated);
      setMessage("Your society is no longer on this request.");
    } catch (err) {
      if (view !== viewSeq.current) return;
      setError(err instanceof ApiError ? err.message : "We couldn't remove your society. Try again.");
    }
  }

  async function handleOfferHelp() {
    if (!token || !post || offer !== "idle") return;
    const view = viewSeq.current;
    setError(null);
    setMessage(null);
    setOffer("sending");
    try {
      await requestConsent(token, post.author.id, post.id);
      if (view !== viewSeq.current) return;
      setOffer("sent");
      setMessage(`Your offer is on its way. You can chat as soon as ${firstName(post.author.name)} accepts.`);
    } catch (err) {
      if (view !== viewSeq.current) return;
      setOffer("idle");
      setError(err instanceof ApiError ? err.message : "We couldn't send your offer. Try again.");
    }
  }

  if (!hydrated) return <main className="page pd-page" />;
  if (!token) {
    return (
      <main className="page">
        <PublicPostView postId={postId} />
      </main>
    );
  }

  const open = post !== null && (post.status === "active" || post.status === "resolved");
  const own = post !== null && viewerId === post.author.id;
  // Without an invite code they can answer people about their own request, and only look at others'.
  const lookOnly = needsInvite && !own;
  const pending = post ? PENDING[post.status] : undefined;

  return (
    <main className={`page pd-page${open && !own && !lookOnly ? " pd-page--has-bar" : ""}`}>
      <Link href="/feed" className="pd-back-link">
        <ChevronLeft size={18} aria-hidden="true" /> Feed
      </Link>

      {loading && !post ? (
        <section className="card stack" aria-busy="true" aria-label="Loading request">
          <Skeleton className="skeleton--pill" width="30%" />
          <Skeleton className="skeleton--title" />
          <Skeleton />
          <Skeleton />
        </section>
      ) : null}

      {error ? <p className="notice notice--error" role="alert">{error}</p> : null}

      {post ? (
        <>
          {pending ? (
            <section className="notice notice--warning pd-pending" role="status">
              <pending.Icon size={20} aria-hidden="true" />
              <div>
                <strong>{post.status === "submitted" && teamChecks(post, needsInvite) ? "Waiting for the HealAll team" : pending.title}</strong>
                <p>{post.status === "submitted" ? submittedText(post, needsInvite) : pending.body}</p>
              </div>
            </section>
          ) : null}

          <article className="card pd-card">
            <div className="feed-card__top">
              <UrgencyBadge urgency={post.urgency} />
              <CategoryBadge category={post.category} />
              {post.status === "resolved" ? <span className="pd-resolved">Resolved</span> : null}
              <time className="feed-card__time" dateTime={post.created_at}>{relativeTime(post.created_at)}</time>
            </div>
            <h1 className="pd-title">{post.title}</h1>
            <p className="pd-body">{post.description}</p>
            {post.city ? (
              <div className="meta-row">
                <span className="meta-row__item"><MapPin size={16} aria-hidden="true" />{placeLine(post)}</span>
                {post.for_someone_else ? (
                  <span className="meta-row__item">
                    <Users size={16} aria-hidden="true" />
                    For someone else{own && post.on_behalf_of ? ` (${onBehalfLabel(post.on_behalf_of).toLowerCase()})` : ""}
                  </span>
                ) : null}
              </div>
            ) : null}
            {post.for_someone_else && !own ? (
              <p className="pd-muted">
                {firstName(post.author.name)} is asking for someone else and is your contact. Agree the details with{" "}
                {firstName(post.author.name)} before you meet anyone.
              </p>
            ) : null}
            {own && post.society ? (
              <button type="button" className="ghost btn-sm pd-remove-society" onClick={() => void handleRemoveSociety()}>
                Remove {post.society} from this request
              </button>
            ) : null}
            <div className="pd-author">
              <Avatar name={post.author.name} size="md" />
              <div className="feed-card__author">
                <span className="feed-card__name">{own ? "You" : post.author.name}</span>
                <VerifiedBadge level={post.author.verification_level} idVerified={post.author.id_verified} />
              </div>
              <ShareButton path={`/posts/${post.id}`} title={post.title} outline />
            </div>
          </article>

          {post.status === "active" && !own && !lookOnly ? (
            <div className="pd-actionbar" id="help">
              <button
                type="button"
                className="btn-primary btn-lg pd-actionbar__btn"
                onClick={handleOfferHelp}
                disabled={offer !== "idle"}
              >
                <MessageCircle size={20} aria-hidden="true" />
                {offer === "sent" ? "Offer sent" : offer === "sending" ? "Sending…" : "I can help"}
              </button>
            </div>
          ) : null}

          {(post.address || post.pincode || (post.latitude != null && post.longitude != null)) && (
            <section className="card stack" aria-labelledby="pd-loc-title">
              <h2 id="pd-loc-title" className="pd-section-title">Location</h2>
              {post.address && <p className="post-loc-address">{post.address}</p>}
              <p className="pd-muted">{post.city}{post.pincode ? ` · ${post.pincode}` : ""}</p>
              {post.location_precision === "area" && (
                <p className="pd-muted">
                  Approximate area.{" "}
                  {post.case?.needs_id && post.case.helper_status === "active"
                    ? "You'll see the exact address once your ID is verified."
                    : `Helpers see the exact address once ${firstName(post.author.name)} accepts them${typeof post.author.id_verified === "boolean" ? " and their ID is verified" : ""}.`}
                </p>
              )}
              {post.latitude != null && post.longitude != null && (
                <>
                  <MapPicker latitude={post.latitude} longitude={post.longitude} onChange={() => { /* read-only */ }} readOnly height={220} />
                  {post.location_precision !== "area" && (
                    <a
                      className="btn-secondary btn-sm post-loc-directions-link"
                      href={`https://www.google.com/maps/dir/?api=1&destination=${post.latitude},${post.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Navigation size={16} aria-hidden="true" /> Directions
                    </a>
                  )}
                </>
              )}
            </section>
          )}

          {!own && post.case ? (
            <JoinCase
              token={token}
              myCase={post.case}
              authorName={firstName(post.author.name)}
              seesAddress={post.location_precision === "exact"}
              onChanged={loadData}
            />
          ) : null}

          {message ? <p className="notice notice--success" role="status">{message}</p> : null}

          {open ? <PostComments comments={comments} loading={loading} readOnly={lookOnly} onSubmit={handleCreateComment} /> : null}

          {!own ? <ReportPost token={token} postId={postId} /> : null}

        </>
      ) : null}
    </main>
  );
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "they";
}
