"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { getPublicPost } from "@/lib/api/public";
import type { PublicPostDetail } from "@/lib/types/public";

interface Props {
  postId: string;
}

/**
 * Read-only view for someone who opens a request's link without signing in,
 * from GET /v1/public/posts/{id}. Who asked, and the comments, are for members.
 *
 * All write CTAs are anchors to /signup?next=... — no auth-required API is
 * called from this component, so we never trigger a stray 401 + auth:expired
 * dispatch from the API client.
 */
export function PublicPostView({ postId }: Props) {
  const [post, setPost] = useState<PublicPostDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      // Reset notFound on each postId so a previous miss can't shadow a
      // valid post when the user navigates between detail URLs.
      setNotFound(false);
      const p = await getPublicPost(postId);
      if (!active) return;
      setNotFound(!p);
      setPost(p);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [postId]);

  // Encode postId so reserved characters can't smuggle extra query params
  // into the `next` redirect target.
  const nextPath = encodeURIComponent(`/posts/${postId}`);
  const signupHref = `/signup?next=${nextPath}`;
  const loginHref = `/login?next=${nextPath}`;

  if (loading) {
    return <p className="muted">Loading…</p>;
  }

  if (notFound || !post) {
    return (
      <section className="card stack">
        <h2 className="public-post-view__h2">Post unavailable</h2>
        <p className="muted">
          This post is no longer publicly visible. It may have been resolved,
          removed, or not yet verified.
        </p>
        <Link href="/" className="btn-ghost btn-sm">
          ← Back to home
        </Link>
      </section>
    );
  }

  return (
    <>
      <div>
        <Link href="/" className="public-post-view__back">
          ← Home
        </Link>
      </div>

      <section className="card stack">
        <div className="row public-post-view__author">
          <div className="public-post-view__author-meta">
            <div className="public-post-view__author-name">{post.city}</div>
          </div>
          <span
            className={post.category === "urgent" ? "badge badge-urgent" : "badge"}
          >
            {post.category.replace(/_/g, " ")}
          </span>
          <span
            className={`badge${post.urgency === "critical" ? " badge-urgent" : ""}`}
          >
            {post.urgency}
          </span>
        </div>
        <h2 className="public-post-view__title">{post.title}</h2>
        <p className="public-post-view__body">{post.description}</p>
        <div className="row public-post-view__actions">
          <Link href={signupHref} className="btn-primary btn-sm">
            ♥ Sign up to help
          </Link>
          <Link href={loginHref} className="btn-ghost btn-sm">
            Sign in
          </Link>
          <span className="public-post-view__helpers">
            {post.helper_count} helping
          </span>
        </div>
      </section>

      <section className="card stack">
        <p className="muted public-post-view__hint">
          Only members see who asked, read the comments and offer help.{" "}
          <Link href={loginHref}>Sign in</Link> or <Link href={signupHref}>sign up</Link>. It&apos;s free,
          and for people 18 and over.
        </p>
      </section>
    </>
  );
}

export default PublicPostView;
