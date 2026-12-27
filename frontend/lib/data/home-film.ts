/**
 * The film on the home page.
 *
 * Paste the YouTube link here once the film is uploaded, in any form YouTube
 * gives it (watch, youtu.be, embed). While it is empty, the home page shows
 * nothing at all: no heading, no gap, no request to YouTube.
 */
export const HOME_FILM_URL: string = "";

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "www.youtube-nocookie.com"]);

/** The 11-character video id in a YouTube link, or null if it isn't one. */
export function youtubeId(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;

  let id: string | null = null;
  if (url.hostname === "youtu.be") {
    id = url.pathname.slice(1);
  } else if (YOUTUBE_HOSTS.has(url.hostname)) {
    id = url.pathname === "/watch" ? url.searchParams.get("v") : url.pathname.replace(/^\/embed\//, "");
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}
