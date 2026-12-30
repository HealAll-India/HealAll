"use client";

import { useEffect } from "react";

import { RUNNING_VERSION, canReload, justReloaded, liveVersion } from "@/lib/fresh-version";

/** What a person does the moment they use the page. */
const TOUCHES = ["pointerdown", "keydown", "wheel"] as const;

/**
 * An open tab or the Android app keeps the version it loaded, for days if
 * nobody reloads it. When someone comes back to HealAll, this loads the live
 * version if theirs is older and they have nothing to lose. Shows nothing.
 */
export function FreshVersion({ reload = () => window.location.reload() }: { reload?: () => void }) {
  useEffect(() => {
    if (!RUNNING_VERSION) return;
    let checking = false;
    let touches = 0;
    const nothingToLose = () => document.visibilityState === "visible" && canReload(window.location.pathname, touches > 0);

    async function check() {
      if (checking || justReloaded() || !nothingToLose()) return;
      checking = true;
      const before = touches;
      const live = await liveVersion();
      checking = false;
      if (!live || live === RUNNING_VERSION) return;
      // They may have left, or started on something, while we waited.
      if (touches === before && nothingToLose()) reload();
    }

    const onReturn = () => void check();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) onReturn(); // Back to a page the browser kept whole.
    };
    const onTouch = () => {
      touches += 1;
    };

    onReturn(); // This page may itself be a copy the browser had saved.
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("pageshow", onPageShow);
    const options = { capture: true, passive: true } as const;
    for (const touch of TOUCHES) window.addEventListener(touch, onTouch, options);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("pageshow", onPageShow);
      for (const touch of TOUCHES) window.removeEventListener(touch, onTouch, options);
    };
  }, [reload]);
  return null;
}
