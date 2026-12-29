import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const flags = vi.hoisted(() => ({ ANNOUNCEMENTS_LIVE: true, ANNOUNCEMENTS_PUBLIC: true }));
vi.mock("@/lib/data/announcements", async (original) => ({
  ...(await original<object>()),
  get ANNOUNCEMENTS_PUBLIC() { return flags.ANNOUNCEMENTS_PUBLIC; },
}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("404"); } }));
vi.mock("@/components/announcements/story-picture", () => ({ drawStory: vi.fn() }));

import NotFound from "@/app/announcements/[id]/not-found";
import Page, { generateMetadata } from "@/app/announcements/[id]/page";
import { findAnnouncement } from "@/lib/api/public";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const other = (n: number) => ({ id: `other-${n}`, title: `Other ${n}`, body: "x" });
const item = {
  id: ID, title: "Never pay", body: "HealAll is free.\n\nAlways.", pinned: true,
  created_at: "2026-12-29T09:00:00Z", edited_at: null, is_new: false,
};
const props = (id = ID) => ({ params: Promise.resolve({ id }) });

const fetchApi = vi.fn();
vi.stubGlobal("fetch", fetchApi);
const answer = (items: object[], has_next = false) => ({ ok: true, json: async () => ({ items, has_next }) });

beforeEach(() => {
  fetchApi.mockReset();
  flags.ANNOUNCEMENTS_PUBLIC = true;
});

describe("findAnnouncement", () => {
  it("looks through older pages, and asks the API every time", async () => {
    fetchApi.mockResolvedValueOnce(answer([other(1)], true)).mockResolvedValueOnce(answer([item]));
    expect(await findAnnouncement(ID.toUpperCase())).toEqual(item);
    expect(fetchApi.mock.calls.map(([url]) => new URL(url).search)).toEqual(["?page=1&per_page=50", "?page=2&per_page=50"]);
    expect(fetchApi.mock.calls[0][1]).toMatchObject({ next: { revalidate: 0 } });
  });

  it("knows one that's gone from an API that doesn't answer", async () => {
    fetchApi.mockResolvedValueOnce(answer([other(1)])).mockResolvedValueOnce({ ok: false });
    expect(await findAnnouncement(ID)).toBe("gone");
    expect(await findAnnouncement(ID)).toBe("unknown");
  });

  it("doesn't trouble the API over something that can't be a link of ours", async () => {
    expect(await findAnnouncement("wp-login.php")).toBe("gone");
    expect(fetchApi).not.toHaveBeenCalled();
  });
});

describe("the link's page", () => {
  it("shows the announcement, with its own preview", async () => {
    fetchApi.mockResolvedValue(answer([item]));
    render(await Page(props()));
    expect(screen.getByRole("article", { name: "Never pay" })).toHaveTextContent("Always.");
    expect(screen.getByRole("link", { name: "All announcements" })).toHaveAttribute("href", "/announcements");
    const url = `https://healallindia.com/announcements/${ID}`;
    expect(await generateMetadata(props())).toMatchObject({
      alternates: { canonical: url },
      openGraph: { title: "Never pay", description: "HealAll is free. Always.", url },
    });
  });

  it("says so kindly when it was taken down, and stays out of search", async () => {
    fetchApi.mockResolvedValue(answer([other(1)]));
    await expect(Page(props())).rejects.toThrow("404");
    expect(await generateMetadata(props())).toMatchObject({ robots: { index: false } });
    render(<NotFound />);
    expect(screen.getByText("This announcement isn't here any more")).toBeInTheDocument();
  });

  it("offers another try, and doesn't call it gone, when the API doesn't answer", async () => {
    fetchApi.mockRejectedValue(new Error("down"));
    await expect(Page(props())).rejects.toThrow("Couldn't load");
    expect(await generateMetadata(props())).not.toHaveProperty("robots");
  });

  it("has no links while announcements are for members only", async () => {
    flags.ANNOUNCEMENTS_PUBLIC = false;
    await expect(Page(props())).rejects.toThrow("404");
    expect(fetchApi).not.toHaveBeenCalled();
  });
});
