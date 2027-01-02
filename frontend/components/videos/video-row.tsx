"use client";

import { type MouseEvent, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

import { clock, type Video, watchUrl } from "@/lib/data/videos";

/** Cards to scroll sideways. Pressing one plays it here; the same link opens it on YouTube in a new tab. */
export function VideoRow({ videos }: { videos: Video[] }) {
  const [playing, setPlaying] = useState<Video | null>(null);
  const rail = useRef<HTMLUListElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  useEffect(() => {
    const row = rail.current;
    if (!row) return;
    const look = () =>
      setMore({ left: row.scrollLeft > 4, right: row.scrollLeft + row.clientWidth < row.scrollWidth - 4 });
    look();
    row.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    return () => {
      row.removeEventListener("scroll", look);
      window.removeEventListener("resize", look);
    };
  }, [videos]);

  function play(event: MouseEvent, video: Video) {
    // Someone asking for a new tab gets YouTube, as with any link.
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    setPlaying(video);
  }

  function scroll(direction: 1 | -1) {
    const row = rail.current;
    row?.scrollBy({ left: direction * row.clientWidth * 0.8 });
  }

  return (
    <div className="videos">
      <ul ref={rail} className="videos__rail">
        {videos.map((video) => (
          <li key={video.id} className={video.tall ? "video-card video-card--tall" : "video-card"}>
            <a href={watchUrl(video.id)} target="_blank" rel="noopener noreferrer" onClick={(e) => play(e, video)}>
              <span className="video-card__cover" aria-hidden="true">
                {/* An upright video fills only the middle third of its cover, so ask for one wide enough. */}
                <Image
                  src={`/video-covers/${video.id}`}
                  alt=""
                  fill
                  sizes={video.tall ? "570px" : "(max-width: 640px) 290px, 480px"}
                />
                <span className="video-card__play" />
                {video.seconds > 0 ? <span className="video-card__time">{clock(video.seconds)}</span> : null}
              </span>
              <span className="video-card__title">
                <span className="sr-only">Play: </span>
                {video.title}
                {video.seconds > 0 ? <span className="sr-only">, {clock(video.seconds)}</span> : null}
              </span>
            </a>
          </li>
        ))}
      </ul>
      {more.left ? (
        <button type="button" className="videos__more videos__more--left" aria-label="Earlier videos" onClick={() => scroll(-1)}>
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
      ) : null}
      {more.right ? (
        <button type="button" className="videos__more videos__more--right" aria-label="More videos" onClick={() => scroll(1)}>
          <ChevronRight size={22} aria-hidden="true" />
        </button>
      ) : null}
      {playing ? <VideoDialog video={playing} onClose={() => setPlaying(null)} /> : null}
    </div>
  );
}

function VideoDialog({ video, onClose }: { video: Video; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);

  // The browser's own dialog: Escape and Android's back button close it, and focus returns to the card.
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={video.tall ? "video-dialog video-dialog--tall" : "video-dialog"}
      aria-label={video.title}
      onClose={onClose}
      // Only the darkened page around it is the dialog itself.
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="video-dialog__box">
        <div className="video-dialog__head">
          <p className="video-dialog__title">{video.title}</p>
          <button type="button" className="ghost video-dialog__close" aria-label="Close video" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <iframe
          className="video-dialog__player"
          src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0&playsinline=1`}
          title={video.title}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          // YouTube refuses to play when it can't see which site embeds it.
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
        <div className="video-dialog__foot">
          <span>HealAll will never ask you for money.</span>
          <a href={watchUrl(video.id)} target="_blank" rel="noopener noreferrer">
            Watch on YouTube ↗
          </a>
        </div>
      </div>
    </dialog>
  );
}
