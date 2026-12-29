import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { canReload, justReloaded, liveVersion } from "@/lib/fresh-version";

beforeEach(() => {
  document.body.innerHTML = "<main><button>Share</button></main>";
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("canReload", () => {
  it.each(["/", "/feed", "/announcements", "/announcements/abc", "/posts/abc", "/cases", "/changelog"])(
    "allows a page people only read: %s",
    (path) => expect(canReload(path, true)).toBe(true),
  );

  it.each([
    "/posts/new",
    "/login",
    "/signup",
    "/signup/otp",
    "/verify-otp",
    "/verify-id",
    "/whatsapp",
    "/profile",
    "/messages/abc",
    "/cases/abc",
    "/admin",
    "/delete-account",
    "/a-page-made-later",
  ])("never reloads %s", (path) => expect(canReload(path, false)).toBe(false));

  it.each([
    ["unsent words", "<textarea>Is this still</textarea>"],
    ["a search", '<input type="search" value="blood">'],
    ["a chosen filter", "<select><option value=''>All</option><option selected>Delhi</option></select>"],
    ["a chosen category", '<div><button aria-pressed="false">All</button><button aria-pressed="true">Food</button></div>'],
    ["a ticked box", '<input type="checkbox" checked>'],
    ["rich text", '<div contenteditable="true">Hello</div>'],
    ["an open share list or menu", '<button aria-expanded="true">Share</button>'],
    ["an open dialog", '<div role="dialog"></div>'],
    ["the film", '<iframe src="https://www.youtube-nocookie.com/embed/x"></iframe>'],
  ])("waits for %s", (_, html) => {
    document.body.innerHTML = html;
    expect(canReload("/feed", false)).toBe(false);
  });

  it("waits while a field has the cursor, even an empty one", () => {
    document.body.innerHTML = "<textarea></textarea>";
    expect(canReload("/posts/abc", true)).toBe(true);
    document.querySelector("textarea")?.focus();
    expect(canReload("/posts/abc", true)).toBe(false);
  });

  it("waits for a chosen file", () => {
    document.body.innerHTML = '<input type="file">';
    expect(canReload("/posts/abc", true)).toBe(true);
    Object.defineProperty(document.querySelector("input"), "value", { value: "C:\\fakepath\\photo.jpg" });
    expect(canReload("/posts/abc", true)).toBe(false);
  });

  it("ignores untouched fields and filters", () => {
    document.body.innerHTML =
      '<input type="search"><input type="hidden" value="x"><select><option value="">All</option></select>' +
      '<div><button aria-pressed="true">All</button><button aria-pressed="false">Food</button></div>';
    expect(canReload("/feed", true)).toBe(true);
  });

  it("waits while something is being sent, but not while an untouched page loads", () => {
    document.body.innerHTML = '<div aria-busy="true"></div>';
    expect(canReload("/feed", true)).toBe(false);
    expect(canReload("/feed", false)).toBe(true);
  });
});

describe("liveVersion", () => {
  it("asks the site itself, never a saved copy", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("abc\n"));
    vi.stubGlobal("fetch", fetch);
    expect(await liveVersion()).toBe("abc");
    expect(fetch).toHaveBeenCalledWith("/version", expect.objectContaining({ cache: "no-store" }));
  });

  it.each([
    ["offline", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["an error page", () => Promise.resolve(new Response("<html>", { status: 500 }))],
    ["an empty answer", () => Promise.resolve(new Response(""))],
  ])("doesn't know when it gets %s", async (_, answer) => {
    vi.stubGlobal("fetch", vi.fn(answer));
    expect(await liveVersion()).toBeNull();
  });
});

describe("justReloaded", () => {
  const arrive = (type: string, now: number) => {
    // jsdom has no page load entries of its own.
    vi.stubGlobal("performance", { getEntriesByType: () => (type ? [{ type }] : []), now: () => now });
  };
  it.each([
    ["reload", 5_000, true],
    ["reload", 61_000, false],
    ["navigate", 5_000, false],
    ["back_forward", 5_000, false],
    ["", 5_000, false],
  ])("arrived by %s, %i ms ago: %s", (type, now, expected) => {
    arrive(type, now);
    expect(justReloaded()).toBe(expected);
  });
});
