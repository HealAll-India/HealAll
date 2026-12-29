/**
 * Where visitors can get the HealAll app, by phone.
 *
 * Anything written here is public: this repository is open, and /install shows
 * these links to every visitor. While a link is empty (or not one we accept),
 * its button doesn't show and /install falls back to the browser's own install.
 *
 * - ANDROID_APK_LINK: only the APK signed with the HealAll upload key, from a
 *   GitHub release of this repository. Test builds (tags starting
 *   "android-test-") are signed with a throwaway key and are never offered.
 * - PLAY_STORE_LINK: the Play listing, once it is public.
 * - APP_STORE_LINK: the App Store listing, once it is public. Apple lets
 *   websites install iPhone apps only in the EU, so until then iPhone visitors
 *   get Add to Home Screen, never a download button.
 */
export const ANDROID_APK_LINK: string = "";
export const PLAY_STORE_LINK: string = "";
export const APP_STORE_LINK: string = "";

const ANDROID_PACKAGE = "com.healallindia.app";

function parse(link: string): URL | null {
  try {
    const url = new URL(link.trim());
    return url.protocol === "https:" && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

/** A signed release APK on this repository's GitHub releases, or null. */
export function androidApk(link: string): string | null {
  const url = parse(link);
  if (!url || url.hostname !== "github.com" || url.search || url.hash) return null;
  const match = /^\/HealAll-India\/HealAll\/releases\/download\/([A-Za-z0-9._-]+)\/[A-Za-z0-9._-]+\.apk$/.exec(url.pathname);
  if (!match || match[1].startsWith("android-test-")) return null;
  return url.href;
}

/** HealAll's own Google Play listing, or null. */
export function playStore(link: string): string | null {
  const url = parse(link);
  if (!url || url.hostname !== "play.google.com" || url.pathname !== "/store/apps/details") return null;
  return url.searchParams.get("id") === ANDROID_PACKAGE ? `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}` : null;
}

/** An App Store app listing, or null. */
export function appStore(link: string): string | null {
  const url = parse(link);
  if (!url || url.hostname !== "apps.apple.com" || url.search || url.hash) return null;
  return /^\/([a-z]{2}\/)?app\/[a-z0-9-]+\/id\d+$/.test(url.pathname) ? url.href : null;
}

export interface AppDownloads {
  apk: string | null;
  play: string | null;
  appStore: string | null;
}

export const APP_DOWNLOADS: AppDownloads = {
  apk: androidApk(ANDROID_APK_LINK),
  play: playStore(PLAY_STORE_LINK),
  appStore: appStore(APP_STORE_LINK),
};
