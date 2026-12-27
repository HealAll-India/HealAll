import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HOME_FILM_URL, youtubeId } from "@/lib/data/home-film";
import nextConfig from "@/next.config";
import { HomeFilm } from "../home-film";

const ID = "abcDEF_-123";

describe("youtubeId", () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=5s`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}?si=share`,
    `https://www.youtube.com/embed/${ID}`,
    ` https://youtu.be/${ID} `,
  ])("reads the id from %s", (link) => {
    expect(youtubeId(link)).toBe(ID);
  });

  it.each([
    "",
    "not a link",
    ID,
    `http://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com.example.com/watch?v=${ID}`,
    `https://example.com/watch?v=${ID}`,
    "https://www.youtube.com/watch",
    "https://www.youtube.com/@healall",
    "https://youtu.be/short",
    `https://youtu.be/${ID}/more`,
  ])("refuses %j", (link) => {
    expect(youtubeId(link)).toBeNull();
  });
});

describe("HomeFilm", () => {
  it.each(["", "https://example.com/film"])("renders nothing for the link %j", (link) => {
    const { container } = render(<HomeFilm link={link} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("is given either no link or one it can play", () => {
    expect(HOME_FILM_URL === "" || youtubeId(HOME_FILM_URL) !== null).toBe(true);
  });

  it("loads nothing from YouTube until play is pressed", () => {
    const { container } = render(<HomeFilm link={`https://youtu.be/${ID}`} />);
    expect(container.querySelector("iframe, img, script")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /play the film/i }));

    const src = new URL(screen.getByTitle<HTMLIFrameElement>("See how HealAll works").src);
    expect(src.origin).toBe("https://www.youtube-nocookie.com");
    expect(src.pathname).toBe(`/embed/${ID}`);
  });

  it("moves focus into the player, so keyboard users don't lose their place", () => {
    render(<HomeFilm link={`https://youtu.be/${ID}`} />);
    const play = screen.getByRole("button", { name: /play the film/i });
    play.focus();
    fireEvent.click(play);
    expect(screen.getByTitle("See how HealAll works")).toHaveFocus();
  });

  it("links to the film on YouTube", () => {
    render(<HomeFilm link={`https://youtu.be/${ID}`} />);
    expect(screen.getByRole("link", { name: /watch on youtube/i })).toHaveAttribute(
      "href",
      `https://www.youtube.com/watch?v=${ID}`,
    );
  });

  it("is allowed to load the player by the site's content policy", async () => {
    const [{ headers }] = await nextConfig.headers!();
    const policy = headers.find((h) => h.key === "Content-Security-Policy")!.value;
    const frameSrc = policy.split(";").find((d) => d.trim().startsWith("frame-src"))!;
    expect(frameSrc.split(/\s+/)).toContain("https://www.youtube-nocookie.com");
  });
});
