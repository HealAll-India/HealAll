import { getVideos } from "@/lib/api/youtube";
import { YOUTUBE_URL } from "@/lib/data/videos";

import { VideoRow } from "./video-row";

/** HealAll's YouTube videos on the home page. Renders nothing until there is one. */
export async function HomeVideos() {
  const videos = await getVideos();
  if (videos.length === 0) return null;

  return (
    <section id="videos" className="hsec" aria-labelledby="home-videos-title">
      <div className="hsec__card">
        <div className="hsec__head">
          <div className="hsec__head-left">
            <div className="hsec__icon" aria-hidden="true">🎬</div>
            <div>
              <span className="hsec__pill">New here? Start with these</span>
              <h2 id="home-videos-title" className="hsec__title">Watch HealAll</h2>
              <p className="hsec__sub">How HealAll works, and why people help each other here.</p>
            </div>
          </div>
        </div>

        <VideoRow videos={videos} />

        <div className="hsec__foot">
          <span className="hsec__note">
            <strong>HealAll will never ask you for money.</strong> Videos load from YouTube when you press play.
          </span>
          <a href={YOUTUBE_URL} target="_blank" rel="noopener noreferrer" className="btn-primary">
            See our YouTube channel ↗
          </a>
        </div>
      </div>
    </section>
  );
}
