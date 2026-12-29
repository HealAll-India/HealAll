import { RUNNING_VERSION } from "@/lib/fresh-version";

/** Which version of the site is live, so a page left open can tell it is older. A fixed file, made at build time. */
export const dynamic = "force-static";

export function GET() {
  return new Response(RUNNING_VERSION, { headers: { "Content-Type": "text/plain" } });
}
