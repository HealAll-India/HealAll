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

/** The newest of these, whatever is pinned above it. */
export function newestAnnouncement<T extends { created_at: string }>(items: readonly T[]): T | null {
  return items.reduce<T | null>(
    (newest, item) => (!newest || Date.parse(item.created_at) > Date.parse(newest.created_at) ? item : newest),
    null,
  );
}
