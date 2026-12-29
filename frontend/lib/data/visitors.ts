/**
 * When the home page shows each visitor total. Until a total reaches its
 * number only admins see it, on /admin/analytics: "2 visitors today" tells
 * someone who needs help that nobody is here. Set both to 1 to always show them.
 */
export const VISITORS_SHOWN_FROM = { today: 10, allTime: 100 } as const;

/** India has one time zone and no daylight saving. */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Today's date in India, as 2026-12-29. */
export function indiaDay(now: number = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** When the next day starts in India, in epoch milliseconds. */
export function nextIndiaMidnight(now: number = Date.now()): number {
  return (Math.floor((now + IST_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - IST_OFFSET_MS;
}

/** 29 December 2026 */
export function longDate(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
