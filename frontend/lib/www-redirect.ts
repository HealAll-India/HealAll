/**
 * www.healallindia.com serves the same site, but Google sign-in only knows
 * healallindia.com, so on www it fails with "origin_mismatch". Send every www
 * request to the same path and query on healallindia.com, which is also the
 * address the sitemap, the canonical links and the Android app use.
 *
 * /.well-known/ stays on both names so app link files keep answering.
 * Temporary (307) for now, so it can be undone without browsers remembering it.
 */
export const WWW_HOST = "www.healallindia.com";
export const MAIN_ORIGIN = "https://healallindia.com";

export function wwwRedirects() {
  const onWww = [{ type: "host" as const, value: WWW_HOST }];
  return [
    { source: "/", has: onWww, destination: `${MAIN_ORIGIN}/`, permanent: false },
    {
      source: "/:path((?!\\.well-known/).+)",
      has: onWww,
      destination: `${MAIN_ORIGIN}/:path`,
      permanent: false,
    },
  ];
}
