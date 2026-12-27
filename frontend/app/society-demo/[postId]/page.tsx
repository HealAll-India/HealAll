"use client";
// Throwaway preview with made-up people. Never merge.
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import FeedPage from "@/app/feed/page";
import NewPostPage from "@/app/posts/new/page";
import PostDetailClient from "@/app/posts/[postId]/post-detail-client";
import { useAuthStore } from "@/lib/stores/auth-store";
import data from "./fixtures.json";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function Demo() {
  const { postId } = useParams<{ postId: string }>();
  const own = useSearchParams().get("own") === "1";
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const real = window.fetch;
    window.fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input : input.url, location.href);
      const at = url.pathname.indexOf("/v1/");
      if (at < 0) return real(input as RequestInfo, init);
      const path = url.pathname.slice(at);
      const q = url.searchParams;
      if (path === "/v1/feed/societies") return json(q.get("city") ? data.societies : { items: [] });
      if (path === "/v1/feed") return json(q.get("society") ? data.feedPalm : q.get("city") ? data.feedPune : data.feed);
      if (path === "/v1/posts" && init?.method === "POST") return json(data.flat, 422);
      if (path.endsWith("/society")) return json({ ...data.ownPost, society: null });
      if (/^\/v1\/posts\/[^/]+$/.test(path)) return json(own ? data.ownPost : data.post);
      if (path.endsWith("/comments")) return json([]);
      if (path === "/v1/posts") return json({ items: [], page: 1, per_page: 20, total: 0, has_next: false });
      return json({ error: { code: "NOT_FOUND", message: "Not in the demo" } }, 404);
    };
    useAuthStore.setState({
      accessToken: "demo",
      user: { id: own ? data.meera : data.me.id, name: own ? "Meera Joshi" : "Asha Rao", verification_level: 1, roles: ["helper"] } as never,
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReady(true);
    return () => { window.fetch = real; };
  }, [own]);
  if (!ready) return null;
  return postId === "feed" ? <FeedPage /> : postId === "ask" ? <NewPostPage /> : <PostDetailClient />;
}

export default function Page() { return <Suspense><Demo /></Suspense>; }
