import { describe, expect, it } from "vitest";

import { APP_DOWNLOADS, androidApk, appStore, playStore } from "@/lib/data/app-downloads";

describe("app download links", () => {
  it("start empty, so nothing is offered yet", () => {
    expect(APP_DOWNLOADS).toEqual({ apk: null, play: null, appStore: null });
  });

  it("accept only a release APK from this repository", () => {
    const ok = "https://github.com/HealAll-India/HealAll/releases/download/android-v1.0.0/HealAll.apk";
    expect(androidApk(ok)).toBe(ok);
    expect(androidApk("https://github.com/someone/HealAll/releases/download/v1/HealAll.apk")).toBeNull();
    expect(androidApk("http://github.com/HealAll-India/HealAll/releases/download/v1/HealAll.apk")).toBeNull();
    expect(androidApk("https://github.com/HealAll-India/HealAll/releases/download/v1/HealAll.zip")).toBeNull();
    expect(androidApk(`${ok}?x=1`)).toBeNull();
    expect(androidApk("")).toBeNull();
  });

  it("never offer a test build", () => {
    expect(
      androidApk("https://github.com/HealAll-India/HealAll/releases/download/android-test-2026-12-26/HealAll-test.apk"),
    ).toBeNull();
  });

  it("accept only HealAll's own Play listing", () => {
    expect(playStore("https://play.google.com/store/apps/details?id=com.healallindia.app&hl=en")).toBe(
      "https://play.google.com/store/apps/details?id=com.healallindia.app",
    );
    expect(playStore("https://play.google.com/store/apps/details?id=com.other.app")).toBeNull();
  });

  it("accept only an App Store app page", () => {
    expect(appStore("https://apps.apple.com/in/app/healall/id1234567890")).toBe(
      "https://apps.apple.com/in/app/healall/id1234567890",
    );
    expect(appStore("https://apps.apple.com.evil.example/app/healall/id1")).toBeNull();
  });
});
