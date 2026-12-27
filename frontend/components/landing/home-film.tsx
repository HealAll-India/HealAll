import { HOME_FILM_URL, youtubeId } from "@/lib/data/home-film";
import { FilmPlayer } from "@/components/landing/film-player";

/** The "What is HealAll?" film. Renders nothing until a YouTube link is set. */
export function HomeFilm({ link = HOME_FILM_URL }: { link?: string }) {
  const id = youtubeId(link);
  if (!id) return null;

  return (
    <section id="film" className="hsec" aria-labelledby="film-title">
      <div className="hsec__card">
        <div className="hsec__head">
          <div className="hsec__head-left">
            <div className="hsec__icon" aria-hidden="true">🎬</div>
            <div>
              <span className="hsec__pill">New here? Start with this</span>
              <h2 id="film-title" className="hsec__title">See how HealAll works</h2>
              <p className="hsec__sub">
                Who it&apos;s for, how to ask for help, how to give it, and how members keep each other safe.
              </p>
            </div>
          </div>
        </div>

        <FilmPlayer videoId={id} />

        <div className="hsec__foot">
          <span className="hsec__note">
            <strong>HealAll will never ask you for money.</strong> The film loads from YouTube when you press play.
          </span>
          <a
            href={`https://www.youtube.com/watch?v=${id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="hsec__foot-link"
          >
            Watch on YouTube ↗
          </a>
        </div>
      </div>
    </section>
  );
}
