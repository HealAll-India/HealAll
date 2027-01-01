/**
 * Members' reads go through this site to the API (see goesThroughSite in
 * lib/api/client.ts). Nothing else may: for people without an account the API
 * counts each visitor's own address, and from here everyone has this site's.
 */

/** The parts of the API that work without an account. Browsers ask it for these directly. */
const WITHOUT_ACCOUNT = ["auth", "public", "issue-reports", "webhooks"];

/** Plain words between single slashes, so none of them can come in another spelling ("%61uth", "x/../auth"). */
const MEMBERS_PATH = `(?!(?:${WITHOUT_ACCOUNT.join("|")})(?:/|$))[\\w-]+(?:/[\\w-]+)*`;

const MEMBERS_READ = new RegExp(`^/v1/${MEMBERS_PATH}$`);

/** Whether this site passes on a member's read of this API path, like "/v1/feed". */
export function isMembersRead(path: string): boolean {
  return MEMBERS_READ.test(path);
}

/** The rule in next.config.ts that passes them on. */
export function memberReads(apiBaseUrl: string) {
  return {
    source: `/api/v1/:path(${MEMBERS_PATH})`,
    has: [{ type: "header" as const, key: "authorization" }],
    destination: `${apiBaseUrl}/v1/:path`,
  };
}
