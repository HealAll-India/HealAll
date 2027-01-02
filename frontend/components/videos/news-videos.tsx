import { getVideos } from "@/lib/api/youtube";
import { YOUTUBE_URL } from "@/lib/data/videos";

import { VideoRow } from "./video-row";
import { YouTubeLink } from "./youtube-link";

/** The same videos above the announcements, in a smaller row. Renders nothing until there is one. */
export async function NewsVideos() {
  const videos = await getVideos();
  if (videos.length === 0) return null;

  return (
    <section className="news-videos" aria-labelledby="news-videos-title">
      <div className="news-videos__head">
        <h2 id="news-videos-title">Videos</h2>
        <YouTubeLink href={YOUTUBE_URL} text="See all on" />
      </div>
      <VideoRow videos={videos} />
    </section>
  );
}
