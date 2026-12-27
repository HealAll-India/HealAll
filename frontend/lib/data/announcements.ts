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
