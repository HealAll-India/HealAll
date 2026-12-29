import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Announcement } from "@/lib/types/api";

const drawStory = vi.hoisted(() => vi.fn());
vi.mock("../story-picture", () => ({ drawStory, STORY_WIDTH: 1080, STORY_HEIGHT: 1920 }));

import { ShareAnnouncement } from "../share-announcement";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const URL_OF_IT = `https://healallindia.com/announcements/${ID}`;
const item: Announcement = {
  id: ID, title: "Never pay", body: "HealAll is free.", pinned: false,
  created_at: "2026-12-29T09:00:00Z", edited_at: null, is_new: false,
};
const picture = new File(["png"], "healall-announcement.png", { type: "image/png" });

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => act(async () => void fireEvent.click(button(name)));

/** A browser with these abilities, and the share panel open. */
async function open(abilities: Partial<Record<"share" | "canShare" | "clipboard", unknown>> = {}) {
  vi.stubGlobal("navigator", { userAgent: "test", ...abilities });
  render(<ShareAnnouncement item={item} />);
  await press("Share");
}

beforeEach(() => {
  drawStory.mockReset().mockResolvedValue(picture);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("draws nothing until someone wants to share, and closes again", async () => {
  await open();
  expect(drawStory).toHaveBeenCalledOnce();
  expect(button("Share")).toHaveAttribute("aria-expanded", "true");
  await press("Share");
  expect(screen.queryByRole("group")).toBeNull();
});

it("opens WhatsApp with the title, text and link", async () => {
  await open();
  const link = screen.getByRole("link", { name: "Send on WhatsApp" });
  expect(new URL(link.getAttribute("href")!).searchParams.get("text")).toBe(`Never pay\n\nHealAll is free.\n\n${URL_OF_IT}`);
});

it("hands the picture alone to the device's share list", async () => {
  const share = vi.fn().mockResolvedValue(undefined);
  await open({ share, canShare: () => true });
  await press("Post to a story");
  expect(share).toHaveBeenCalledWith({ files: [picture] });
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

it("says nothing when they close the list, and what to do when it doesn't open", async () => {
  const share = vi.fn().mockRejectedValueOnce(new DOMException("", "AbortError")).mockRejectedValue(new DOMException("", "NotAllowedError"));
  await open({ share, canShare: () => true });
  await press("Post to a story");
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  await press("Post to a story");
  expect(screen.getByRole("status")).toHaveTextContent("Save the picture");
});

it.each([
  ["no share list", {}],
  ["a share list that takes no pictures", { share: vi.fn(), canShare: () => false }],
])("with %s, saves the picture instead", async (_, abilities) => {
  await open(abilities);
  expect(screen.queryByRole("button", { name: "Post to a story" })).toBeNull();
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }));
  const saved: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(`${this.download} ${this.href}`);
  });
  await press("Save picture");
  expect(saved).toEqual(["healall-announcement.png blob:x"]);
});

it("waits for the picture, and keeps the link when there can't be one", async () => {
  let fail = () => {};
  drawStory.mockReturnValue(new Promise((_, reject) => { fail = () => reject(new Error("x")); }));
  await open({ share: vi.fn(), canShare: () => true });
  expect(button("Post to a story")).toBeDisabled();
  expect(button("Save picture")).toBeDisabled();
  await act(async () => fail());
  expect(screen.getByText(/couldn't make the story picture/)).toBeInTheDocument();
  expect(button("Copy link")).toBeEnabled();
});

it("copies the link, or shows it when copying isn't allowed", async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error("no"));
  await open({ clipboard: { writeText } });
  await press("Copy link");
  expect(writeText).toHaveBeenCalledWith(URL_OF_IT);
  expect(screen.getByRole("status")).toHaveTextContent("Link copied.");
  await press("Copy link");
  expect(screen.getByRole("status")).toHaveTextContent(URL_OF_IT);
});
