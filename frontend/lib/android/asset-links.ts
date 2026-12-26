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
 * A hand-run Android Build without the upload key signs with a throwaway key
 * that the runner deletes after the build, so nobody holds its private key
 * and listing its fingerprint lets no one else sign as HealAll. Listing it
 * opens that test app full screen. Remove these once the upload key signs
 * test builds, and before the Play launch.
 */
export const TEST_BUILD_FINGERPRINTS: readonly string[] = [
  // android-test-2026-12-26 (Android Build run 51941671777, CN=HealAll CI build)
  "EB:90:A6:5D:86:1D:CB:0B:F3:24:F0:AF:94:40:3D:72:79:BC:45:3A:DD:16:55:6A:4A:CD:A1:83:4C:CC:56:C9",
];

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

/** Fingerprints from env plus the published test builds, without repeats. */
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
