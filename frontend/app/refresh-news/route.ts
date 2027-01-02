import { revalidateTag } from "next/cache";

import { NEWS_TAG } from "@/lib/api/public";

/**
 * Drops the site's copies of the news, so the next visitor gets what the API
 * has now. Called after an admin's change. Open to anyone on purpose: it
 * changes nothing, and asking the API for the news is public anyway.
 */
export function POST() {
  revalidateTag(NEWS_TAG, { expire: 0 });
  return new Response(null, { status: 204 });
}
