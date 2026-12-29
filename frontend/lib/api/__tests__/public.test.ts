import { afterEach, describe, expect, it, vi } from "vitest";

import { countVisit } from "@/lib/api/public";

afterEach(() => vi.unstubAllGlobals());

describe("countVisit", () => {
  it("sends one flag and nothing about the visitor or the page", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    expect(await countVisit(true)).toBe(true);

    const [url, init] = fetch.mock.calls[0];
    expect(new URL(url).pathname + new URL(url).search).toBe("/v1/public/visits?first=true");
    // No body or headers: the browser sends it as one request, with no permission check first.
    expect(init).toEqual({ method: "POST", credentials: "omit", referrerPolicy: "strict-origin", keepalive: true });
  });

  it("fails quietly when refused or unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 429 })));
    expect(await countVisit(false)).toBe(false);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    expect(await countVisit(false)).toBe(false);
  });
});
