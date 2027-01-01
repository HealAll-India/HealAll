import { describe, expect, it } from "vitest";
// The matcher Next.js itself uses for rewrites. It ships without types.
// @ts-expect-error no declaration file
import { compile, match } from "next/dist/compiled/path-to-regexp";

import { memberReads } from "@/lib/site-reads";
import nextConfig from "@/next.config";

const API = "http://localhost:8000";
const ID = "6f1c0a52-3a55-4d0e-9a41-0c7f0f6f3b1e";

/** Where at the API a request to this site ends up, or null if the site doesn't pass it on. */
function passedTo(path: string, headers = ["authorization"]): string | null {
  const rule = memberReads(API);
  if (!rule.has.every((h) => headers.includes(h.key))) return null;
  const found: { params: object } | false = match(rule.source, { strict: true })(path);
  return found ? API + compile(rule.destination.slice(API.length), { validate: false })(found.params) : null;
}

describe("requests this site passes on to the API", () => {
  it("is the rule the site runs with", async () => {
    expect(await nextConfig.rewrites?.()).toContainEqual(memberReads(API));
  });

  it.each(["feed", "batch", "users/me", `posts/${ID}/comments`, "moderation/triage/config", "push/public-key"])(
    "a member's read: %s",
    (path) => expect(passedTo(`/api/v1/${path}`)).toBe(`${API}/v1/${path}`),
  );

  it("nothing without a sign-in", () => {
    expect(passedTo("/api/v1/feed", [])).toBeNull();
  });

  // There the API counts each visitor's own address, and from here all have the site's.
  it.each(["auth", "auth/signup", "auth/google/login", "public/visits", "issue-reports", "webhooks/whatsapp"])(
    "not what works without an account: %s",
    (path) => expect(passedTo(`/api/v1/${path}`)).toBeNull(),
  );

  it.each([
    "%61uth/signup",
    "%2561uth/signup",
    "auth%2Fsignup",
    "feed%2F..%2Fauth%2Fsignup",
    "feed/../auth/signup",
    "./auth/signup",
    "/auth/signup",
    "AUTH/signup",
    "auth;x/signup",
    "feed\\..\\auth\\signup",
  ])("not that in another spelling either: %s", (path) => expect(passedTo(`/api/v1/${path}`)).toBeNull());
});
