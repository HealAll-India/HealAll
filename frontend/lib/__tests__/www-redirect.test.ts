import { describe, expect, it } from "vitest";
// The matcher Next.js itself uses for redirects. It ships without types.
// @ts-expect-error no declaration file
import { compile, match } from "next/dist/compiled/path-to-regexp";

import { MAIN_ORIGIN, WWW_HOST, wwwRedirects } from "@/lib/www-redirect";

/** Where a request ends up, or null if no redirect applies. Next.js carries the query over by itself. */
function redirectFor(host: string, url: string): string | null {
  const { pathname, search } = new URL(url, `https://${host}`);
  for (const rule of wwwRedirects()) {
    if (!rule.has.every((h) => h.type === "host" && h.value === host)) continue;
    const found: { params: object } | false = match(rule.source, { decode: decodeURIComponent })(pathname);
    if (!found) continue;
    const dest = new URL(rule.destination);
    const path = compile(dest.pathname, { validate: false })(found.params as object);
    return `${dest.origin}${path}${search}`;
  }
  return null;
}

describe("www.healallindia.com goes to healallindia.com", () => {
  it("keeps the path and the query of an invite link", () => {
    expect(redirectFor(WWW_HOST, "/signup?invite=HEAL-AB12CD")).toBe(`${MAIN_ORIGIN}/signup?invite=HEAL-AB12CD`);
  });

  it("sends the home page and sign-in page", () => {
    expect(redirectFor(WWW_HOST, "/")).toBe(`${MAIN_ORIGIN}/`);
    expect(redirectFor(WWW_HOST, "/login")).toBe(`${MAIN_ORIGIN}/login`);
    expect(redirectFor(WWW_HOST, "/posts/abc/edit")).toBe(`${MAIN_ORIGIN}/posts/abc/edit`);
  });

  it("leaves app link files answering on www", () => {
    expect(redirectFor(WWW_HOST, "/.well-known/assetlinks.json")).toBeNull();
    expect(redirectFor(WWW_HOST, "/.well-known/apple-app-site-association")).toBeNull();
  });

  it("never redirects healallindia.com itself or a preview address, so there is no loop", () => {
    for (const host of ["healallindia.com", "frontend-abc123-team.vercel.app", "localhost:3000"]) {
      expect(redirectFor(host, "/login")).toBeNull();
      expect(redirectFor(host, "/")).toBeNull();
    }
  });

  it("is temporary, so it can be undone cleanly", () => {
    expect(wwwRedirects().every((rule) => rule.permanent === false)).toBe(true);
  });
});
