"use client";

import { useState } from "react";

/**
 * A cover with a play button that swaps in YouTube's player when pressed.
 * Nothing is requested from YouTube before that, so visitors who don't watch
 * the film are never seen by it, and the page stays light.
 */
export function FilmPlayer({ videoId }: { videoId: string }) {
  const [playing, setPlaying] = useState(false);

  if (playing) {
    return (
      <div className="film">
        <iframe
          className="film__frame"
          src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1`}
          title="See how HealAll works"
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          // YouTube refuses to play when it can't see which site embeds it.
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
          // The button that had focus is gone; keep keyboard users in place.
          ref={(frame) => frame?.focus()}
        />
      </div>
    );
  }

  return (
    <button type="button" className="film film--cover" onClick={() => setPlaying(true)}>
      <span className="film__play" aria-hidden="true" />
      <span className="film__line" aria-hidden="true">Real neighbours. Real help.</span>
      <span className="sr-only">Play the film: See how HealAll works</span>
    </button>
  );
}
