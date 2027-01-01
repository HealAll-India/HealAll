import { getLatestAnnouncement } from "@/lib/api/public";

/**
 * The newest announcement's title, for visitors' notice. Served from the
 * site's own cache, so page views don't each wake the API: it is asked at
 * most once every five minutes, however many people visit.
 */
export const dynamic = "force-static";
export const revalidate = 300;

export async function GET() {
  return Response.json(await getLatestAnnouncement());
}
