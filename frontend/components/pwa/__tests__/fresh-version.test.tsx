import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const version = vi.hoisted(() => ({
  RUNNING_VERSION: "old",
  canReload: vi.fn(),
  justReloaded: vi.fn(),
  liveVersion: vi.fn(),
}));
vi.mock("@/lib/fresh-version", () => version);

import { FreshVersion } from "@/components/pwa/fresh-version";

const reload = vi.fn();
let shown: DocumentVisibilityState;

/** Open the page while it is still the live version, then forget that first check. */
async function open() {
  version.liveVersion.mockResolvedValue("old");
  await act(async () => void render(<FreshVersion reload={reload} />));
  version.liveVersion.mockClear();
}
async function turn(state: DocumentVisibilityState) {
  shown = state;
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
}

beforeEach(() => {
  shown = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => shown);
  version.RUNNING_VERSION = "old";
  version.canReload.mockReset().mockReturnValue(true);
  version.justReloaded.mockReset().mockReturnValue(false);
  version.liveVersion.mockReset();
  reload.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe("FreshVersion", () => {
  it("loads the live version when someone comes back to an older page", async () => {
    await open();
    version.liveVersion.mockResolvedValue("new");
    await turn("hidden");
    expect(version.liveVersion).not.toHaveBeenCalled();
    await turn("visible");
    expect(reload).toHaveBeenCalledOnce();
  });

  it("replaces an old copy the browser had saved, on load and on Back", async () => {
    version.liveVersion.mockResolvedValue("new");
    await act(async () => void render(<FreshVersion reload={reload} />));
    expect(reload).toHaveBeenCalledOnce();

    await act(async () => void window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false })));
    expect(reload).toHaveBeenCalledOnce();
    await act(async () => void window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["the page is the live version", "old"],
    ["the live version can't be told", null],
  ])("leaves the page alone when %s", async (_, live) => {
    await open();
    version.liveVersion.mockResolvedValue(live);
    await turn("visible");
    expect(reload).not.toHaveBeenCalled();
  });

  it("waits while there is something to lose, then updates on a later return", async () => {
    await open();
    version.liveVersion.mockResolvedValue("new");
    version.canReload.mockReturnValue(false);
    await turn("visible");
    expect(reload).not.toHaveBeenCalled();
    version.canReload.mockReturnValue(true);
    await turn("visible");
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each([
    ["they tap", () => window.dispatchEvent(new Event("pointerdown"))],
    ["they type", () => window.dispatchEvent(new Event("keydown"))],
    ["a form opens", () => version.canReload.mockReturnValue(false)],
    ["they leave", () => void (shown = "hidden")],
  ])("doesn't reload if %s while it is checking", async (_, happens) => {
    await open();
    let answer: (live: string) => void = () => {};
    version.liveVersion.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await turn("visible");
    happens();
    await act(async () => answer("new"));
    expect(reload).not.toHaveBeenCalled();
  });

  it("asks once, however many events one return sends", async () => {
    await open();
    version.liveVersion.mockReturnValue(new Promise(() => {}));
    await turn("visible");
    await turn("visible");
    expect(version.liveVersion).toHaveBeenCalledOnce();
  });

  it("never reloads a page that has just reloaded", async () => {
    version.justReloaded.mockReturnValue(true);
    version.liveVersion.mockResolvedValue("new");
    await act(async () => void render(<FreshVersion reload={reload} />));
    await turn("visible");
    expect(version.liveVersion).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it("does nothing in a build without a version", async () => {
    version.RUNNING_VERSION = "";
    version.liveVersion.mockResolvedValue("new");
    await act(async () => void render(<FreshVersion reload={reload} />));
    await turn("visible");
    expect(version.liveVersion).not.toHaveBeenCalled();
  });
});
