/**
 * The videos on HealAll's YouTube channel, read by our server from YouTube's
 * own API, so a new upload shows up by itself.
 *
 * The public feed (feeds/videos.xml) needs no key, but YouTube's robots.txt
 * closes it to programs and it fails for hours at a time. The API is free: a
 * refresh costs 3 of the 10,000 units a day.
 *
 * Needs YOUTUBE_API_KEY (Vercel, server only). Without it there are no videos,
 * and the pages leave the section out.
 */

import { unstable_cache } from "next/cache";

import type { Video } from "@/lib/data/videos";

const CHANNEL_ID = "UCzplF7xzufl_5k4mltcjZ4A";
/** YouTube keeps every channel's uploads in a playlist with the channel's id, "UC" swapped for "UU". */
const UPLOADS_ID = CHANNEL_ID.replace(/^UC/, "UU");

const REFRESH_SECONDS = 600;
const SHOWN = 20;
/** YouTube's rules: nothing read from its API may be kept longer without asking again. */
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

interface Uploads {
  items?: { contentDetails: { videoId: string } }[];
}
interface Details {
  items?: {
    id: string;
    snippet: { title: string; liveBroadcastContent?: string };
    status: { privacyStatus: string; embeddable: boolean };
    contentDetails: { duration?: string };
    player: { embedWidth?: string; embedHeight?: string };
  }[];
}
interface Channel {
  items?: { brandingSettings?: { channel?: { unsubscribedTrailer?: string } } }[];
}

/** Null when YouTube says there is no such thing. Throws when it can't answer. */
async function ask<T>(what: string, query: Record<string, string>): Promise<T | null> {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${what}?${new URLSearchParams(query)}`, {
    headers: { "X-Goog-Api-Key": process.env.YOUTUBE_API_KEY ?? "" },
    cache: "no-store",
    signal: AbortSignal.timeout(5000)
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`YouTube answered ${res.status} for ${what}`);
  return (await res.json()) as T;
}

/** YouTube writes lengths like PT3M58S. */
export function toSeconds(duration = ""): number {
  const [, d, h, m, s] = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(duration) ?? [];
  return Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(m ?? 0) * 60 + Number(s ?? 0);
}

export async function readChannel(): Promise<{ at: number; videos: Video[] }> {
  const at = Date.now();
  // A channel without public videos has no uploads playlist: that's a 404, and an empty list.
  const uploads = await ask<Uploads>("playlistItems", {
    part: "contentDetails",
    playlistId: UPLOADS_ID,
    maxResults: String(SHOWN)
  });
  const ids = (uploads?.items ?? []).map((item) => item.contentDetails.videoId);
  if (ids.length === 0) return { at, videos: [] };

  const [details, channel] = await Promise.all([
    // With a largest size given, YouTube also says how wide and high the player is.
    ask<Details>("videos", {
      part: "snippet,status,contentDetails,player",
      id: ids.join(","),
      maxWidth: "1280",
      maxHeight: "1280"
    }),
    // Only decides what comes first, so the list doesn't depend on it.
    ask<Channel>("channels", { part: "brandingSettings", id: CHANNEL_ID }).catch(() => null)
  ]);

  const videos = (details?.items ?? [])
    .filter(
      (item) =>
        item.status.privacyStatus === "public" &&
        item.status.embeddable &&
        (item.snippet.liveBroadcastContent ?? "none") === "none"
    )
    .map((item) => ({
      id: item.id,
      title: item.snippet.title,
      seconds: toSeconds(item.contentDetails.duration),
      tall: Number(item.player.embedHeight ?? 0) > Number(item.player.embedWidth ?? 0)
    }))
    .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));

  // The video YouTube Studio calls the channel trailer comes first, then the newest.
  const trailer = channel?.items?.[0]?.brandingSettings?.channel?.unsubscribedTrailer;
  videos.sort((a, b) => Number(b.id === trailer) - Number(a.id === trailer));
  return { at, videos };
}

// When a refresh throws, Next keeps the last list it has, so YouTube being down never empties the row.
const readCached = unstable_cache(readChannel, ["youtube-videos"], { revalidate: REFRESH_SECONDS });

/** Never throws: a page without videos beats no page. */
export async function getVideos(): Promise<Video[]> {
  if (!process.env.YOUTUBE_API_KEY) return [];
  try {
    const { at, videos } = await readCached();
    return Date.now() - at < KEEP_MS ? videos : [];
  } catch (err) {
    console.error("Can't read HealAll's YouTube videos:", err instanceof Error ? err.message : err);
    return [];
  }
}
