import { getVideos } from "@/lib/api/youtube";

/**
 * A video's cover picture, fetched from YouTube by our server, so visitors'
 * browsers ask YouTube for nothing until they press play. Only for videos on
 * HealAll's own list: this must not become a way to fetch anyone's pictures.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const videos = await getVideos();
  if (!videos.some((video) => video.id === id)) return new Response(null, { status: 404 });

  // The large one is missing for videos uploaded in low quality. Both are 16:9;
  // an upright video stands in the middle of them.
  for (const size of ["maxresdefault", "mqdefault"]) {
    try {
      const res = await fetch(`https://i.ytimg.com/vi/${id}/${size}.jpg`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        return new Response(res.body, {
          headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=3600, s-maxage=86400" }
        });
      }
    } catch {
      // Try the next size.
    }
  }
  return new Response(null, { status: 502 });
}
