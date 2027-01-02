import { getLatestAnnouncement } from "@/lib/api/public";

/**
 * The newest announcement's title, for visitors' notice. Served from the
 * site's own cache, so page views don't each wake the API: it is asked about
 * once an hour, however many people visit, and when an admin changes the news.
 */
export const dynamic = "force-static";
export const revalidate = 300;

export async function GET() {
  return Response.json(await getLatestAnnouncement());
}
