import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Announcement, AnnouncementList } from "@/lib/types/api";

const api = vi.hoisted(() => ({ listAnnouncements: vi.fn(), markAnnouncementsSeen: vi.fn() }));
vi.mock("@/lib/api/announcements", () => api);

import { AnnouncementNotice } from "../announcement-notice";
import { isNewsNoticeHidden } from "../nav-config";
import { ANNOUNCEMENTS_SEEN } from "../use-announcement-count";

const NOW = new Date("2026-12-29T10:00:00Z");
const fetchLatest = vi.fn();

function news(id: string, created_at: string, extra: Partial<Announcement> = {}): Announcement {
  return { id, title: `Title ${id}`, body: "Body", pinned: false, created_at, edited_at: null, is_new: true, ...extra };
}

function list(...items: Announcement[]): AnnouncementList {
  return { items, page: 1, per_page: 20, total: items.length, has_next: false, latest_at: items[0]?.created_at ?? null };
}

function visitorNews(latest: { id: string; title: string; created_at: string } | null, ok = true) {
  fetchLatest.mockResolvedValue({ ok, json: async () => latest });
}

async function show(props: Partial<React.ComponentProps<typeof AnnouncementNotice>> = {}) {
  let view!: ReturnType<typeof render>;
  await act(async () => void (view = render(<AnnouncementNotice token={null} unread={null} hidden={false} {...props} />)));
  return view;
}

const notice = () => screen.queryByRole("region", { name: "New announcement" });
const dismiss = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: "Dismiss announcement" })));

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.stubGlobal("fetch", fetchLatest);
  api.markAnnouncementsSeen.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("members", () => {
  it("asks for nothing while there is nothing unread", async () => {
    await show({ token: "t", unread: 0 });
    expect(notice()).toBeNull();
    expect(api.listAnnouncements).not.toHaveBeenCalled();
    expect(fetchLatest).not.toHaveBeenCalled();
  });

  it("shows the newest unread one, not what is pinned above it, and how many more there are", async () => {
    api.listAnnouncements.mockResolvedValue(
      list(
        news("pinned", "2026-12-20T09:00:00Z", { pinned: true }),
        news("read", "2026-12-29T09:59:00Z", { is_new: false }),
        news("newest", "2026-12-29T09:00:00.5Z"),
      ),
    );
    await show({ token: "t", unread: 2 });
    expect(notice()).toHaveTextContent("Title newest");
    expect(notice()).toHaveTextContent("and 1 more");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/announcements");
  });

  it("counts a dismissed notice as seen and refreshes the badge", async () => {
    api.listAnnouncements.mockResolvedValue(list(news("a", "2026-12-29T09:00:00.123456Z")));
    const seen = vi.fn();
    window.addEventListener(ANNOUNCEMENTS_SEEN, seen);
    await show({ token: "t", unread: 1 });
    await dismiss();
    window.removeEventListener(ANNOUNCEMENTS_SEEN, seen);
    expect(notice()).toBeNull();
    expect(api.markAnnouncementsSeen).toHaveBeenCalledWith("t", "2026-12-29T09:00:00.123456Z");
    expect(seen).toHaveBeenCalledOnce();
  });

  it("stays dismissed when saving that fails, without an error", async () => {
    api.listAnnouncements.mockResolvedValue(list(news("a", "2026-12-29T09:00:00Z")));
    api.markAnnouncementsSeen.mockRejectedValue(new Error("offline"));
    await show({ token: "t", unread: 1 });
    await dismiss();
    expect(notice()).toBeNull();
  });

  it("comes back for the next announcement", async () => {
    api.listAnnouncements.mockResolvedValue(list(news("a", "2026-12-29T09:00:00Z")));
    const view = await show({ token: "t", unread: 1 });
    await dismiss();
    api.listAnnouncements.mockResolvedValue(list(news("b", "2026-12-29T09:30:00Z")));
    for (const unread of [0, 1]) {
      await act(async () => view.rerender(<AnnouncementNotice token="t" unread={unread} hidden={false} />));
    }
    expect(notice()).toHaveTextContent("Title b");
  });

  it("goes once they open the announcements page", async () => {
    api.listAnnouncements.mockResolvedValue(list(news("a", "2026-12-29T09:00:00Z")));
    await show({ token: "t", unread: 1 });
    act(() => void window.dispatchEvent(new Event(ANNOUNCEMENTS_SEEN)));
    expect(notice()).toBeNull();
  });
});

describe("visitors", () => {
  it("shows recent news from the site's own copy, and stores nothing when dismissed", async () => {
    visitorNews({ id: "a", title: "Hello all", created_at: "2026-12-28T09:00:00Z" });
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await show();
    expect(notice()).toHaveTextContent("Hello all");
    expect(notice()).not.toHaveTextContent("more");
    expect(fetchLatest).toHaveBeenCalledExactlyOnceWith("/latest-announcement");
    await dismiss();
    expect(notice()).toBeNull();
    expect(api.markAnnouncementsSeen).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });

  it("leaves out news older than two weeks", async () => {
    visitorNews({ id: "a", title: "Old", created_at: "2026-12-15T09:00:00Z" });
    await show();
    expect(notice()).toBeNull();
  });

  it("shows nothing when there is none or it can't be loaded", async () => {
    visitorNews(null);
    (await show()).unmount();
    visitorNews(null, false);
    (await show()).unmount();
    fetchLatest.mockRejectedValue(new Error("offline"));
    await show();
    expect(notice()).toBeNull();
  });

  it("starts with what the server sent, and keeps it when asking again fails", async () => {
    const first = { id: "a", title: "From the server", created_at: "2026-12-28T09:00:00Z" };
    visitorNews(null, false);
    const view = await show({ first });
    expect(notice()).toHaveTextContent("From the server");
    view.unmount();
    visitorNews({ id: "b", title: "Newer", created_at: "2026-12-29T09:00:00Z" });
    await show({ first });
    expect(notice()).toHaveTextContent("Newer");
  });

  it("stays away after opening the page, even if the news arrives later", async () => {
    let arrive!: (value: unknown) => void;
    fetchLatest.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    await show();
    act(() => void window.dispatchEvent(new Event(ANNOUNCEMENTS_SEEN)));
    await act(async () => arrive({ ok: true, json: async () => ({ id: "a", title: "Hi", created_at: "2026-12-29T09:00:00Z" }) }));
    expect(notice()).toBeNull();
  });
});

it.each([
  ["/", false],
  ["/feed", false],
  ["/messages", false],
  ["/announcements", true],
  ["/login", true],
  ["/signup", true],
  ["/signup/otp", true],
  ["/verify-otp", true],
  ["/posts/new", true],
  ["/messages/abc", true],
])("on %s the notice is hidden: %s", (path, hidden) => {
  expect(isNewsNoticeHidden(path)).toBe(hidden);
});
