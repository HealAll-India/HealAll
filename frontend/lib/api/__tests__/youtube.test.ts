import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/video-covers/[id]/route";

import { getVideos, readChannel, toSeconds } from "../youtube";

// Next's cache needs Next around it. Here every call reads YouTube afresh.
vi.mock("next/cache", () => ({ unstable_cache: (read: unknown) => read }));

function details(id: string, over: { privacyStatus?: string; embeddable?: boolean; live?: string; tall?: boolean } = {}) {
  return {
    id,
    snippet: { title: `Title of ${id}`, liveBroadcastContent: over.live ?? "none" },
    status: { privacyStatus: over.privacyStatus ?? "public", embeddable: over.embeddable ?? true },
    contentDetails: { duration: "PT44S" },
    player: over.tall ? { embedWidth: "720", embedHeight: "1280" } : { embedWidth: "1280", embedHeight: "720" }
  };
}

/** What YouTube answers, by the last part of the address. A number is an error. */
let youtube: Record<string, object | number>;
const fetchMock = vi.fn(async (address: string | URL, _init?: RequestInit) => {
  const answer = youtube[new URL(address).pathname.split("/").pop()!] ?? 404;
  return typeof answer === "number" ? new Response(null, { status: answer }) : Response.json(answer);
});

beforeEach(() => {
  vi.stubEnv("YOUTUBE_API_KEY", "the-key");
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  youtube = {
    playlistItems: { items: ["new", "old", "film"].map((videoId) => ({ contentDetails: { videoId } })) },
    videos: { items: [details("film"), details("old"), details("new", { tall: true })] },
    channels: { items: [{ brandingSettings: { channel: { unsubscribedTrailer: "film" } } }] }
  };
});
afterEach(() => {
  fetchMock.mockClear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("HealAll's videos from YouTube", () => {
  it("puts the channel's trailer first, then the newest", async () => {
    expect(await getVideos()).toEqual([
      { id: "film", title: "Title of film", seconds: 44, tall: false },
      { id: "new", title: "Title of new", seconds: 44, tall: true },
      { id: "old", title: "Title of old", seconds: 44, tall: false }
    ]);
  });

  it("is newest first when the trailer can't be read", async () => {
    youtube.channels = 403;
    expect((await getVideos()).map((v) => v.id)).toEqual(["new", "old", "film"]);
  });

  it("leaves out what visitors can't play here", async () => {
    youtube.videos = {
      items: [
        details("film", { privacyStatus: "unlisted" }),
        details("old", { embeddable: false }),
        details("new", { live: "upcoming" })
      ]
    };
    expect(await getVideos()).toEqual([]);
  });

  it("has an empty list, not an error, while the channel has no public videos", async () => {
    youtube.playlistItems = 404;
    expect((await readChannel()).videos).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([403, 500])("throws on a %i, so the last list is kept, and the page gets none without one", async (status) => {
    youtube.playlistItems = status;
    await expect(readChannel()).rejects.toThrow(String(status));
    expect(await getVideos()).toEqual([]);
  });

  it("sends the key in a header, never in an address that could be logged", async () => {
    await getVideos();
    for (const [address, init] of fetchMock.mock.calls) {
      expect(String(address)).not.toContain("the-key");
      expect(new Headers(init?.headers).get("X-Goog-Api-Key")).toBe("the-key");
    }
  });

  it("asks nothing without a key", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "");
    expect(await getVideos()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("drops a list YouTube hasn't confirmed for 30 days", async () => {
    vi.spyOn(Date, "now").mockReturnValueOnce(0);
    expect(await getVideos()).toEqual([]);
  });

  it.each([["PT3M58S", 238], ["PT1H2M5S", 3725], ["P1DT1S", 86401], ["P0D", 0], [undefined, 0]])("reads %s", (text, seconds) => {
    expect(toSeconds(text)).toBe(seconds);
  });
});

describe("/video-covers/[id]", () => {
  const cover = (id: string) => GET(new Request("http://localhost"), { params: Promise.resolve({ id }) });
  const covers = () => fetchMock.mock.calls.map(([address]) => String(address)).filter((address) => address.includes("ytimg"));

  it("falls back to the smaller picture", async () => {
    youtube["mqdefault.jpg"] = {};
    const res = await cover("new");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/jpeg");
    expect(covers()).toEqual(["https://i.ytimg.com/vi/new/maxresdefault.jpg", "https://i.ytimg.com/vi/new/mqdefault.jpg"]);
  });

  it("fetches nothing for a video that isn't HealAll's", async () => {
    expect((await cover("someone-elses")).status).toBe(404);
    expect(covers()).toEqual([]);
  });

  it("says so when YouTube has no picture", async () => {
    expect((await cover("new")).status).toBe(502);
  });
});
