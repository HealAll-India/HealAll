"use client";

import { useEffect } from "react";

import { countVisit } from "@/lib/api/public";
import { indiaDay, nextIndiaMidnight } from "@/lib/data/visitors";

/** The last India date this browser was counted on. Described in the privacy policy, section 9. */
export const VISIT_KEY = "healall-visit";

/** What a person does and a page load or a script doesn't. Scrolling comes with one of these. */
const SIGNS_OF_A_PERSON = ["pointerdown", "wheel", "keydown"] as const;

/** Count this browser unless it was counted today. The API learns only whether it is new. */
async function countOncePerDay(): Promise<void> {
  const today = indiaDay();
  let last: string | null;
  try {
    last = localStorage.getItem(VISIT_KEY);
    if (last === today) return;
    // Before asking, so a second tab doesn't count this browser again.
    localStorage.setItem(VISIT_KEY, today);
  } catch {
    return; // Storage is blocked: we couldn't remember, and would count every page.
  }
  if (await countVisit(last === null)) return;
  try {
    if (last === null) localStorage.removeItem(VISIT_KEY);
    else localStorage.setItem(VISIT_KEY, last);
  } catch {
    // Then this visit stays uncounted.
  }
}

/** Counts people who use the site, on any page, at most once a day each. Shows nothing. */
export function CountVisit() {
  useEffect(() => {
    if (navigator.webdriver) return;
    // One try per page load and day: an app left open overnight counts again.
    let nextTry = 0;
    function onSign(event: Event) {
      if (!event.isTrusted || Date.now() < nextTry) return;
      nextTry = nextIndiaMidnight();
      void countOncePerDay();
    }
    const options = { capture: true, passive: true } as const;
    for (const sign of SIGNS_OF_A_PERSON) window.addEventListener(sign, onSign, options);
    return () => {
      for (const sign of SIGNS_OF_A_PERSON) window.removeEventListener(sign, onSign, options);
    };
  }, []);
  return null;
}
