"use client";

import { useEffect, useState } from "react";

export default function RouteTest() {
  const [out, setOut] = useState("running");
  useEffect(() => {
    (async () => {
      const lines: string[] = [];
      const go = async (name: string, url: string, headers: Record<string, string> = {}) => {
        const r = await fetch(url, { headers, credentials: "include" });
        const body = (await r.text()).slice(0, 140);
        lines.push([name, r.status, r.headers.get("cache-control"), r.headers.get("x-vercel-cache"), r.headers.get("cf-cache-status"), body].join(" | "));
      };
      await go("no token", "/api/v1/users/me");
      await go("bad token", "/api/v1/users/me", { Authorization: "Bearer not-a-real-token" });
      await go("announcements with bad token", "/api/v1/announcements", { Authorization: "Bearer not-a-real-token" });
      await go("again", "/api/v1/announcements", { Authorization: "Bearer not-a-real-token" });
      await go("announcements", "/api/v1/announcements");
      await go("query", "/api/v1/public/posts?page=1&per_page=3");
      setOut(lines.join("\n") + "\ndone");
    })().catch((e) => setOut(String(e)));
  }, []);
  return <pre>{out}</pre>;
}
