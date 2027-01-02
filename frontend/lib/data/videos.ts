/** HealAll on YouTube. */
export const YOUTUBE_URL = "https://www.youtube.com/@healallindia";

export interface Video {
  /** YouTube's 11-character id. */
  id: string;
  title: string;
  seconds: number;
  /** Upright, like a Short. */
  tall: boolean;
}

export function watchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}

/** "3:58", or "1:02:05" from an hour up. */
export function clock(seconds: number): string {
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  const shown = parts[0] ? parts : parts.slice(1);
  return shown.map((n, i) => (i ? String(n).padStart(2, "0") : String(n))).join(":");
}
