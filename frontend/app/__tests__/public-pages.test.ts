import type { Metadata } from "next";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/font/google", () => ({ Noto_Sans: () => ({}), Fraunces: () => ({}) }));

const PAGES: Record<string, () => Promise<{ metadata: Metadata }>> = {
  "/": () => import("../page"),
  "/announcements": () => import("../announcements/page"),
  "/changelog": () => import("../changelog/page"),
  "/child-safety": () => import("../child-safety/page"),
  "/community": () => import("../community/page"),
  "/contributors": () => import("../contributors/page"),
  "/delete-account": () => import("../delete-account/page"),
  "/install": () => import("../install/page"),
  "/login": () => import("../login/layout"),
  "/privacy-policy": () => import("../privacy-policy/page"),
  "/signup": () => import("../signup/layout"),
  "/terms": () => import("../terms/page"),
};

describe("public pages, as search engines and link previews see them", () => {
  it("each have their own address, title and preview", async () => {
    const titles = new Set<unknown>();
    for (const [path, load] of Object.entries(PAGES)) {
      const { metadata } = await load();
      expect(metadata.alternates?.canonical, path).toBe(path);
      expect(metadata.openGraph, path).toMatchObject({ url: path, title: metadata.title, description: metadata.description });
      titles.add(metadata.title);
    }
    expect(titles.size).toBe(Object.keys(PAGES).length);
  });

  it("don't pass an address on to pages that set none", async () => {
    const { metadata } = (await import("../layout")) as { metadata: Metadata };
    expect(metadata.alternates).toBeUndefined();
    expect(metadata.openGraph).not.toHaveProperty("url");
  });
});
