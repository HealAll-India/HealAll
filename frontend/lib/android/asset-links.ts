/**
 * Digital Asset Links for the HealAll Android app (a Trusted Web Activity).
 *
 * Android only opens the app full screen, without a browser address bar, when
 * https://healallindia.com/.well-known/assetlinks.json lists the SHA-256
 * fingerprint of the key the installed app was signed with. With Play App
 * Signing that is Google's app signing key, so list it as well as the upload
 * key. Both come from env so a key change needs no code change.
 */

export const DEFAULT_ANDROID_PACKAGE = "com.healallindia.app";

/**
 * Signing certificates of published test builds (GitHub pre-releases).
 *
 * Empty for the Play launch: the app is signed with the upload key, and with
 * Google's app signing key once installed from Play, and both come from
 * ANDROID_SHA256_CERT_FINGERPRINTS. A throwaway-key test build listed here
 * would open full screen as HealAll, so only list one while it is being
 * tested, and take it out again before a release.
 */
export const TEST_BUILD_FINGERPRINTS: readonly string[] = [];

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/** Parse a comma- or whitespace-separated list, keeping only well-formed SHA-256 fingerprints. */
export function parseFingerprints(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  for (const part of raw.split(/[\s,]+/)) {
    const value = part.trim().toUpperCase();
    if (FINGERPRINT.test(value)) seen.add(value);
  }
  return [...seen];
}

/** Fingerprints from env plus any listed test builds, without repeats. */
export function allFingerprints(raw: string | undefined): string[] {
  return [...new Set([...parseFingerprints(raw), ...TEST_BUILD_FINGERPRINTS])];
}

export function buildAssetLinks(packageName: string, fingerprints: string[]) {
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: packageName,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}
