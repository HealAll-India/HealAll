import { readFileSync } from "node:fs";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { clock, type Video } from "@/lib/data/videos";
import nextConfig from "@/next.config";

import { HomeVideos } from "../home-videos";
import { NewsVideos } from "../news-videos";
import { VideoRow } from "../video-row";

const getVideos = vi.hoisted(() => vi.fn<() => Promise<Video[]>>());
vi.mock("@/lib/api/youtube", () => ({ getVideos }));

const FILM: Video = { id: "abcDEF_-123", title: "What is HealAll?", seconds: 238, tall: false };
const SHORT: Video = { id: "short567890", title: "I'm fine", seconds: 44, tall: true };

// jsdom has no dialogs.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
beforeEach(() => void getVideos.mockResolvedValue([FILM, SHORT]));

const card = (title: string) => screen.getByRole("link", { name: new RegExp(`^Play:\\s*${title.replace("?", "\\?")}`) });

describe("VideoRow", () => {
  it("asks YouTube for nothing until someone presses play", () => {
    const { container } = render(<VideoRow videos={[FILM, SHORT]} />);
    expect(container.querySelector("iframe")).toBeNull();
    for (const img of container.querySelectorAll("img")) {
      expect(`${img.getAttribute("src")} ${img.getAttribute("srcset")}`).not.toMatch(/ytimg|youtube/);
    }

    expect(fireEvent.click(card(FILM.title))).toBe(false); // stays on the page
    const src = new URL(screen.getByTitle<HTMLIFrameElement>(FILM.title).src);
    expect(src.origin).toBe("https://www.youtube-nocookie.com");
    expect(src.pathname).toBe(`/embed/${FILM.id}`);
    expect(screen.getByRole("link", { name: /watch on youtube/i })).toHaveAttribute("href", `https://www.youtube.com/watch?v=${FILM.id}`);
  });

  it("leaves a click for a new tab to the browser", () => {
    render(<VideoRow videos={[FILM]} />);
    expect(fireEvent.click(card(FILM.title), { ctrlKey: true })).toBe(true);
    expect(screen.queryByTitle(FILM.title)).toBeNull();
    expect(card(FILM.title)).toHaveAttribute("href", `https://www.youtube.com/watch?v=${FILM.id}`);
  });

  it("stops the video when the player closes", () => {
    render(<VideoRow videos={[FILM, SHORT]} />);
    for (const close of [
      () => fireEvent.click(screen.getByRole("button", { name: "Close video" })),
      () => fireEvent.click(screen.getByRole("dialog")), // the dark page around the player
      () => fireEvent(screen.getByRole("dialog"), new Event("close")), // Escape, Android's back button
    ]) {
      fireEvent.click(card(SHORT.title));
      expect(screen.getByTitle(SHORT.title)).toBeInTheDocument();
      close();
      expect(screen.queryByTitle(SHORT.title)).toBeNull();
    }
  });

  it("is allowed to load the player by the site's content policy", async () => {
    const [{ headers }] = await nextConfig.headers!();
    const policy = headers.find((h) => h.key === "Content-Security-Policy")!.value;
    const frameSrc = policy.split(";").find((d) => d.trim().startsWith("frame-src"))!;
    expect(frameSrc.split(/\s+/)).toContain("https://www.youtube-nocookie.com");
  });
});

describe.each([["home", HomeVideos], ["announcements", NewsVideos]])("the videos on the %s page", (_page, Section) => {
  it("show, with a link to the channel", async () => {
    await act(async () => void render(await Section()));
    expect(card(FILM.title)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /on youtube|youtube channel/i })).toHaveAttribute("href", "https://www.youtube.com/@healallindia");
  });

  it("leave no heading and no gap while there are none", async () => {
    getVideos.mockResolvedValue([]);
    expect(await Section()).toBeNull();
  });
});

describe("the rest", () => {
  it.each([[38, "0:38"], [238, "3:58"], [3725, "1:02:05"]])("writes %i seconds as %s", (seconds, shown) => {
    expect(clock(seconds)).toBe(shown);
  });

  it("is in the privacy policy and the terms", () => {
    expect(readFileSync("app/privacy-policy/page.tsx", "utf8")).toContain("YouTube API Services");
    expect(readFileSync("app/terms/page.tsx", "utf8")).toContain("https://www.youtube.com/t/terms");
  });
});
