import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { bundledRead } from "@/lib/api/bundle";

const json = (body: unknown, status = 200) => Response.json(body, { status });
const called = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.map(([url]) => new URL(String(url)));

afterEach(() => vi.unstubAllGlobals());

describe("bundledRead", () => {
  it("sends reads of the same moment as one call and gives each its own answer", async () => {
    const fetchMock = vi.fn(async () => json([{ status: 200, body: { a: 1 } }, { status: 403, body: { error: {} } }]));
    vi.stubGlobal("fetch", fetchMock);

    const [feed, queue, feedAgain] = await Promise.all([
      bundledRead("/v1/feed?page=1", "t"),
      bundledRead("/v1/queue", "t"),
      bundledRead("/v1/feed?page=1", "t")
    ]);

    expect(called(fetchMock)).toHaveLength(1);
    expect(called(fetchMock)[0].pathname).toBe("/api/v1/batch");
    expect(called(fetchMock)[0].searchParams.getAll("read")).toEqual(["/v1/feed?page=1", "/v1/queue"]);
    expect(await feed.json()).toEqual({ a: 1 });
    expect(await feedAgain.json()).toEqual({ a: 1 });
    expect(queue.status).toBe(403);
  });

  it("sends a read on its own as it is", async () => {
    const fetchMock = vi.fn(async () => json({ a: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    await bundledRead("/v1/feed", "t");
    expect(called(fetchMock).map((url) => url.pathname)).toEqual(["/api/v1/feed"]);
  });

  it("never mixes two members' reads", async () => {
    const fetchMock = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", fetchMock);
    await Promise.all([bundledRead("/v1/feed", "one"), bundledRead("/v1/posts", "two")]);
    const tokens = (fetchMock.mock.calls as unknown as [string, { headers: Record<string, string> }][]).map(
      ([, init]) => init.headers.Authorization
    );
    expect(tokens).toEqual(["Bearer one", "Bearer two"]);
  });

  it("asks one by one when the bundle fails, or for what it left out", async () => {
    const fetchMock = vi.fn(async (url: string) => (url.includes("/v1/batch") ? json({}, 502) : json({ url })));
    vi.stubGlobal("fetch", fetchMock);
    const answers = await Promise.all([bundledRead("/v1/feed", "t"), bundledRead("/v1/posts", "t")]);
    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    fetchMock.mockImplementation(async (url: string) =>
      url.includes("/v1/batch") ? json([null, { status: 200, body: 1 }]) : json({ url })
    );
    fetchMock.mockClear();
    await Promise.all([bundledRead("/v1/feed", "t"), bundledRead("/v1/posts", "t")]);
    expect(called(fetchMock).map((url) => url.pathname)).toEqual(["/api/v1/batch", "/api/v1/feed"]);
  });

  describe("while the server is busy", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    const twoReads = () => Promise.all([bundledRead("/v1/feed", "t"), bundledRead("/v1/posts", "t")]);

    it.each([429, 503])("waits and sends the same bundle again after a %s", async (busy) => {
      const fetchMock = vi.fn(async () => json([{ status: 200, body: 1 }, { status: 200, body: 2 }]));
      fetchMock.mockResolvedValueOnce(json({ message: "Service Unavailable" }, busy));
      vi.stubGlobal("fetch", fetchMock);
      const answers = twoReads();
      await vi.advanceTimersByTimeAsync(1_100);
      expect((await answers).map((answer) => answer.status)).toEqual([200, 200]);
      expect(called(fetchMock).map((url) => url.pathname)).toEqual(["/api/v1/batch", "/api/v1/batch"]);
    });

    it("gives up after three more tries, without asking one by one", async () => {
      const fetchMock = vi.fn(async () => json({ message: "Service Unavailable" }, 503));
      vi.stubGlobal("fetch", fetchMock);
      const answers = twoReads();
      await vi.advanceTimersByTimeAsync(8_000);
      expect((await answers).map((answer) => answer.status)).toEqual([503, 503]);
      expect(called(fetchMock).map((url) => url.pathname)).toEqual(Array(4).fill("/api/v1/batch"));
    });
  });
});
