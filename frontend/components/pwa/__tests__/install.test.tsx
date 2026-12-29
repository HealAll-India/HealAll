import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DESKTOP_UA = navigator.userAgent;
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 15; CPH2581) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

const NONE = { apk: null, play: null, appStore: null };
const APK = "https://github.com/HealAll-India/HealAll/releases/download/android-v1.0.0/HealAll.apk";
const PLAY = "https://play.google.com/store/apps/details?id=com.healallindia.app";
const APP_STORE = "https://apps.apple.com/in/app/healall/id1234567890";

function setUserAgent(ua: string) {
  Object.defineProperty(window.navigator, "userAgent", { value: ua, configurable: true });
}

function setStandalone(matches: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({
    matches,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }) as unknown as typeof window.matchMedia;
}

function installOffer(outcome: "accepted" | "dismissed") {
  const prompt = vi.fn().mockResolvedValue(undefined);
  const event = Object.assign(new Event("beforeinstallprompt"), {
    prompt,
    userChoice: Promise.resolve({ outcome, platform: "web" }),
  });
  return { event, prompt };
}

// The install offer lives in module state, so each test gets fresh modules.
async function renderGuide(downloads: { apk: string | null; play: string | null; appStore: string | null } = NONE) {
  vi.resetModules();
  const { InstallGuide } = await import("@/components/pwa/install-guide");
  return render(<InstallGuide downloads={downloads} />);
}

describe("InstallGuide", () => {
  beforeEach(() => setStandalone(false));
  afterEach(() => setUserAgent(DESKTOP_UA));

  it("installs through the browser's own dialog and confirms", async () => {
    await renderGuide();
    const { event, prompt } = installOffer("accepted");
    act(() => {
      window.dispatchEvent(event);
    });
    fireEvent.click(await screen.findByRole("button", { name: /install healall/i }));
    expect(await screen.findByText(/healall is on your home screen/i)).toBeTruthy();
    expect(prompt).toHaveBeenCalledOnce();
  });

  it("keeps the page useful after the dialog is dismissed", async () => {
    await renderGuide();
    const { event } = installOffer("dismissed");
    act(() => {
      window.dispatchEvent(event);
    });
    fireEvent.click(await screen.findByRole("button", { name: /install healall/i }));
    expect(await screen.findByText(/install it from this page any time/i)).toBeTruthy();
    // A browser offer can only be used once; fall back to the menu steps.
    expect(screen.queryByRole("button", { name: /install healall/i })).toBeNull();
    expect(screen.getByText(/on your phone/i)).toBeTruthy();
  });

  it("walks iPhone users through Add to Home Screen", async () => {
    setUserAgent(IPHONE_UA);
    await renderGuide();
    expect(await screen.findByText(/add to home screen/i)).toBeTruthy();
    expect(screen.getAllByText("Share").length).toBeGreaterThan(0);
    expect(screen.getByText("Edit Actions")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /install healall/i })).toBeNull();
  });

  it("shows a computer the steps for each phone", async () => {
    await renderGuide();
    expect(await screen.findByText(/on your phone, go to healallindia.com\/install/i)).toBeTruthy();
    expect(screen.getByText(/tap share \(it may be in the ⋯ menu\), then add to home screen/i)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /download/i })).toBeNull();
  });

  it("says so when already running as the app", async () => {
    setStandalone(true);
    await renderGuide();
    expect(await screen.findByText(/already using the healall app/i)).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  describe("on Android", () => {
    beforeEach(() => setUserAgent(ANDROID_UA));

    it("uses Chrome's menu until there is a download", async () => {
      await renderGuide();
      expect(await screen.findByText(/install app/i)).toBeTruthy();
      expect(screen.queryByRole("link")).toBeNull();
    });

    it("offers the browser's install when Chrome offers it", async () => {
      await renderGuide();
      const { event } = installOffer("accepted");
      act(() => {
        window.dispatchEvent(event);
      });
      expect(await screen.findByRole("button", { name: /install healall/i })).toBeTruthy();
    });

    it("offers the signed APK once it exists", async () => {
      await renderGuide({ ...NONE, apk: APK });
      const link = await screen.findByRole("link", { name: /download the android app/i });
      expect(link.getAttribute("href")).toBe(APK);
    });

    it("prefers Google Play over the APK", async () => {
      await renderGuide({ ...NONE, apk: APK, play: PLAY });
      expect((await screen.findByRole("link", { name: /google play/i })).getAttribute("href")).toBe(PLAY);
      expect(screen.queryByRole("link", { name: /download the android app/i })).toBeNull();
    });
  });

  describe("on iPhone", () => {
    beforeEach(() => setUserAgent(IPHONE_UA));

    it("never shows a download, even when an APK exists", async () => {
      await renderGuide({ ...NONE, apk: APK, play: PLAY });
      expect(await screen.findByText(/add to home screen/i)).toBeTruthy();
      expect(screen.queryByRole("link")).toBeNull();
    });

    it("links to the App Store once the app is listed", async () => {
      await renderGuide({ ...NONE, appStore: APP_STORE });
      expect((await screen.findByRole("link", { name: /app store/i })).getAttribute("href")).toBe(APP_STORE);
    });
  });
});
