import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ANNOUNCEMENTS_SEEN } from "@/components/layout/use-announcement-count";
import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { Announcement, AnnouncementList, UserInfo } from "@/lib/types/api";

const api = vi.hoisted(() => ({
  listAnnouncements: vi.fn(),
  countUnreadAnnouncements: vi.fn(),
  markAnnouncementsSeen: vi.fn(),
  createAnnouncement: vi.fn(),
  updateAnnouncement: vi.fn(),
  deleteAnnouncement: vi.fn(),
}));
vi.mock("@/lib/api/announcements", () => api);
const site = vi.hoisted(() => ({ refreshNews: vi.fn() }));
vi.mock("@/lib/api/public", () => site);

const flags = vi.hoisted(() => ({ ANNOUNCEMENTS_LIVE: true, ANNOUNCEMENTS_PUBLIC: true }));
vi.mock("@/lib/data/announcements", () => flags);

import { AnnouncementsPage } from "../announcements-page";
import { LinkedText } from "../linked-text";

vi.mock("../story-picture", () => ({
  drawStory: () => Promise.reject(new Error("no canvas here")), STORY_WIDTH: 1080, STORY_HEIGHT: 1920,
}));

const LATEST = "2026-12-27T09:00:00.123456Z";

function news(id: string, extra: Partial<Announcement> = {}): Announcement {
  return {
    id, title: `Title ${id}`, body: `Body ${id}`, pinned: false,
    created_at: LATEST, edited_at: null, is_new: false, ...extra,
  };
}

function list(items: Announcement[], extra: Partial<AnnouncementList> = {}): AnnouncementList {
  return { items, page: 1, per_page: 20, total: items.length, has_next: false, latest_at: items.length ? LATEST : null, ...extra };
}

function signIn(roles: string[] = ["helper"]) {
  useAuthStore.getState().setSession("t", { id: "me", name: "Asha Rao", roles } as UserInfo);
}

async function open() {
  await act(async () => void render(<AnnouncementsPage />));
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** What's there besides Share, which everyone gets. */
const otherButtons = () => screen.queryAllByRole("button").filter((b) => b.textContent?.trim() !== "Share");
const press = (name: string | RegExp) => act(async () => void fireEvent.click(button(name)));

beforeEach(() => {
  vi.resetAllMocks();
  api.markAnnouncementsSeen.mockResolvedValue(undefined);
  useAuthStore.getState().clearSession();
});

describe("reading announcements", () => {
  it("lets visitors read, with nothing to mark or manage", async () => {
    api.listAnnouncements.mockResolvedValue(list([news("a")]));
    await open();
    expect(screen.getByText("Title a")).toBeInTheDocument();
    expect(api.listAnnouncements).toHaveBeenCalledWith(null);
    expect(api.markAnnouncementsSeen).not.toHaveBeenCalled();
    expect(otherButtons()).toEqual([]);
  });

  it("comes from the server with the news in it, for search engines and slow phones", () => {
    const html = renderToString(<AnnouncementsPage first={list([news("a")])} />);
    expect(html).toContain("Body a");
    expect(api.listAnnouncements).not.toHaveBeenCalled();
  });

  it("then shows what the API says, asked once and as the member", async () => {
    signIn(["admin"]);
    api.listAnnouncements.mockResolvedValue(list([news("b", { is_new: true })]));
    await act(async () => void render(<AnnouncementsPage first={list([news("a")])} />));
    expect(api.listAnnouncements.mock.calls).toEqual([["t"]]);
    expect(screen.queryByText("Title a")).toBeNull();
    expect(screen.getByText("Title b")).toBeInTheDocument();
    expect(button(/New announcement/)).toBeInTheDocument();
  });

  it("asks visitors to sign in when it's for members only", async () => {
    flags.ANNOUNCEMENTS_PUBLIC = false;
    await open();
    flags.ANNOUNCEMENTS_PUBLIC = true;
    expect(screen.getByText("Sign in to continue")).toBeInTheDocument();
    expect(api.listAnnouncements).not.toHaveBeenCalled();
  });

  it("labels what's new, marks it seen with the API's own time, and refreshes the badge", async () => {
    signIn();
    const seen = vi.fn();
    window.addEventListener(ANNOUNCEMENTS_SEEN, seen);
    api.listAnnouncements.mockResolvedValue(list([news("a", { is_new: true }), news("b", { pinned: true })]));
    await open();
    window.removeEventListener(ANNOUNCEMENTS_SEEN, seen);
    expect(within(screen.getByRole("article", { name: "Title a" })).getByText("New")).toBeInTheDocument();
    expect(within(screen.getByRole("article", { name: "Title b" })).queryByText("New")).toBeNull();
    expect(within(screen.getByRole("article", { name: "Title b" })).getByText("Pinned")).toBeInTheDocument();
    expect(api.markAnnouncementsSeen).toHaveBeenCalledWith("t", LATEST);
    expect(seen).toHaveBeenCalledOnce();
    expect(otherButtons()).toEqual([]);
  });

  it("keeps the New label when the session renews and the list loads again", async () => {
    signIn();
    api.listAnnouncements.mockResolvedValueOnce(list([news("a", { is_new: true })])).mockResolvedValue(list([news("a")]));
    await open();
    await act(async () => useAuthStore.getState().setSession("t2", { id: "me", roles: [] } as unknown as UserInfo));
    expect(api.listAnnouncements).toHaveBeenCalledTimes(2);
    expect(screen.getByText("New")).toBeInTheDocument();
  });

  it("says so when there are none", async () => {
    signIn();
    api.listAnnouncements.mockResolvedValue(list([]));
    await open();
    expect(screen.getByText("No announcements yet")).toBeInTheDocument();
    expect(api.markAnnouncementsSeen).not.toHaveBeenCalled();
  });

  it("shows none, and no error, while the API doesn't have announcements yet", async () => {
    api.listAnnouncements.mockRejectedValue(new ApiError("Not Found", 404));
    await open();
    expect(screen.getByText("No announcements yet")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offers another try when loading fails", async () => {
    signIn();
    api.listAnnouncements.mockRejectedValueOnce(new Error("x")).mockResolvedValue(list([news("a")]));
    await open();
    expect(screen.getByRole("alert")).toHaveTextContent("couldn't load");
    await press("Try again");
    expect(screen.getByText("Title a")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows older ones without repeating any", async () => {
    signIn();
    api.listAnnouncements
      .mockResolvedValueOnce(list([news("a"), news("b")], { has_next: true }))
      .mockResolvedValueOnce(list([news("b"), news("c")], { page: 2 }));
    await open();
    await press("Show older");
    expect(api.listAnnouncements).toHaveBeenLastCalledWith("t", 2);
    expect(screen.getAllByRole("article")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Show older" })).toBeNull();
  });
});

describe("managing announcements", () => {
  beforeEach(() => api.listAnnouncements.mockResolvedValue(list([news("a")])));

  it.each([["moderator"], ["case_verifier"]])("shows a %s no admin buttons", async (role) => {
    signIn([role]);
    await open();
    expect(otherButtons()).toEqual([]);
  });

  it("posts only once there's a title and a message", async () => {
    signIn(["admin"]);
    api.createAnnouncement.mockResolvedValue(news("n"));
    await open();
    await press("New announcement");
    expect(button("Post announcement")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: " Hello all " } });
    expect(button("Post announcement")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "First\n\nSecond" } });
    fireEvent.click(screen.getByRole("switch"));
    await press("Post announcement");
    expect(api.createAnnouncement).toHaveBeenCalledWith("t", { title: "Hello all", body: "First\n\nSecond", pinned: true });
    await waitFor(() => expect(screen.queryByLabelText("Title")).toBeNull());
    expect(api.listAnnouncements).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Posted. You can share it now.")).toBeInTheDocument();
  });

  it("lets admins share, next to their own buttons", async () => {
    signIn(["admin"]);
    await open();
    expect(button("Edit")).toBeInTheDocument();
    await press("Share");
    expect(screen.getByRole("link", { name: "Send on WhatsApp" })).toBeInTheDocument();
    expect(button("Save picture")).toBeInTheDocument();
    expect(button("Delete")).toBeInTheDocument();
  });

  it("opens the ways to share the one just posted, and only that one", async () => {
    signIn(["admin"]);
    api.createAnnouncement.mockResolvedValue(news("n"));
    await open();
    await press("New announcement");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Hello all" } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Hi" } });
    api.listAnnouncements.mockResolvedValue(list([news("a", { pinned: true }), news("n")]));
    await press("Post announcement");
    const share = (id: string) => within(screen.getByRole("article", { name: `Title ${id}` })).getByRole("button", { name: "Share" });
    expect(share("n")).toHaveAttribute("aria-expanded", "true");
    expect(share("a")).toHaveAttribute("aria-expanded", "false");
    await act(async () => void fireEvent.click(share("n")));
    expect(share("n")).toHaveAttribute("aria-expanded", "false");
  });

  it("keeps what was written when posting fails", async () => {
    signIn(["admin"]);
    api.createAnnouncement.mockRejectedValue(new Error("x"));
    await open();
    await press("New announcement");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Hello all" } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Hi" } });
    await press("Post announcement");
    expect(screen.getByRole("alert")).toHaveTextContent("couldn't save");
    expect(site.refreshNews).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Title")).toHaveValue("Hello all");
    expect(button("Post announcement")).toBeEnabled();
  });

  it("edits, pins, and asks before deleting", async () => {
    signIn(["head_admin"]);
    api.updateAnnouncement.mockResolvedValue(news("a"));
    api.deleteAnnouncement.mockResolvedValue(undefined);
    await open();
    await press("Edit");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Better title" } });
    await press("Save changes");
    expect(api.updateAnnouncement).toHaveBeenLastCalledWith("t", "a", { title: "Better title", body: "Body a", pinned: false });
    await press("Pin");
    expect(api.updateAnnouncement).toHaveBeenLastCalledWith("t", "a", { pinned: true });
    await press("Delete");
    expect(api.deleteAnnouncement).not.toHaveBeenCalled();
    await press("Yes, delete");
    expect(api.deleteAnnouncement).toHaveBeenCalledWith("t", "a");
    // Each change tells the site to drop its copy, so visitors don't wait an hour for it.
    expect(site.refreshNews).toHaveBeenCalledTimes(3);
  });
});

describe("LinkedText", () => {
  it("links https addresses and nothing else", () => {
    render(<p><LinkedText text={"Read https://healallindia.com/terms. Not http://a.b or javascript:alert(1)"} /></p>);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "https://healallindia.com/terms");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(document.body).toHaveTextContent("Read healallindia.com/terms. Not http://a.b or javascript:alert(1)");
  });
});

describe("the switches", () => {
  afterEach(() => {
    vi.doUnmock("@/lib/data/announcements");
    vi.resetModules();
  });

  async function shell(live: boolean, isPublic: boolean, signedIn: boolean) {
    vi.resetModules();
    const data = await vi.importActual<object>("@/lib/data/announcements");
    vi.doMock("@/lib/data/announcements", () => ({ ...data, ANNOUNCEMENTS_LIVE: live, ANNOUNCEMENTS_PUBLIC: isPublic }));
    vi.doMock("next/navigation", () => ({
      useSelectedLayoutSegments: () => ["feed"],
      usePathname: () => "/feed",
      useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
      notFound: () => { throw new Error("404"); },
    }));
    api.countUnreadAnnouncements.mockResolvedValue({ unread: 12 });
    api.listAnnouncements.mockResolvedValue(list([news("a", { is_new: true })]));
    const { useAuthStore: store } = await import("@/lib/stores/auth-store");
    store.getState().clearSession();
    if (signedIn) store.getState().setSession("t", { id: "me", name: "Asha", roles: [], verification_level: 0 } as unknown as UserInfo);
    const { AppShell } = await import("@/components/layout/app-shell");
    await act(async () => void render(<AppShell>page</AppShell>));
    return (await import("@/app/announcements/page")).default;
  }

  const link = () => screen.queryByRole("link", { name: /^Announcements/ });
  const notice = () => screen.queryByRole("region", { name: "New announcement" });

  it("off: no button, no request and a 404", async () => {
    const page = await shell(false, true, true);
    expect(link()).toBeNull();
    expect(notice()).toBeNull();
    expect(api.countUnreadAnnouncements).not.toHaveBeenCalled();
    await expect(page()).rejects.toThrow("404");
  });

  it("on: members get the button with their count, and the notice", async () => {
    const page = await shell(true, false, true);
    expect(link()).toHaveAccessibleName("Announcements, 12 new");
    expect(notice()).toHaveTextContent("Title a");
    await expect(page()).resolves.toBeDefined();
  });

  it("on for members only: visitors get no button and no notice", async () => {
    await shell(true, false, false);
    expect(link()).toBeNull();
    expect(notice()).toBeNull();
  });

  it.each([[true, true], [true, false], [false, true]])("sitemap with live %s and public %s", async (live, isPublic) => {
    await shell(live, isPublic, false);
    vi.doMock("@/lib/api/public", () => ({
      getAnnouncements: vi.fn().mockResolvedValue(list([news("a", { edited_at: "2026-12-28T10:00:00Z" })])),
    }));
    const entries = await (await import("@/app/sitemap")).default();
    expect(entries.some(({ url }) => url === "https://healallindia.com/announcements")).toBe(live && isPublic);
    expect(entries.some(({ url }) => url.includes("/posts/"))).toBe(false);
    const item = entries.find(({ url }) => url === "https://healallindia.com/announcements/a");
    expect(item?.lastModified).toEqual(live && isPublic ? new Date("2026-12-28T10:00:00Z") : undefined);
  });

  it("on for everyone: visitors get the button without a count", async () => {
    await shell(true, true, false);
    expect(link()).toHaveAccessibleName("Announcements");
    expect(api.countUnreadAnnouncements).not.toHaveBeenCalled();
  });
});
