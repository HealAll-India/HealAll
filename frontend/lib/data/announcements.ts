/**
 * Whether announcements show on the site.
 *
 * Turned off, nothing shows anywhere: /announcements is a 404, and the top bar
 * button and the Me tab leave it out.
 */
export const ANNOUNCEMENTS_LIVE: boolean = true;

/**
 * Whether people who aren't signed in see the button and can read the page.
 * The API needs ANNOUNCEMENTS_PUBLIC on too, or it refuses them.
 */
export const ANNOUNCEMENTS_PUBLIC: boolean = true;

/** Visitors have no record of what they've seen, so older news isn't shown to them as new. */
const VISITOR_DAYS = 14;

/** Whether this is recent enough for the notice visitors get. */
export function isRecentNews(item: { created_at: string }): boolean {
  return Date.now() - Date.parse(item.created_at) < VISITOR_DAYS * 24 * 60 * 60 * 1000;
}

/** The newest of these, whatever is pinned above it. */
export function newestAnnouncement<T extends { created_at: string }>(items: readonly T[]): T | null {
  return items.reduce<T | null>(
    (newest, item) => (!newest || Date.parse(item.created_at) > Date.parse(newest.created_at) ? item : newest),
    null,
  );
}
