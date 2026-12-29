"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";

/**
 * Keeps what someone typed, or their browser filled in, before the page's
 * scripts had loaded. React starts from its own empty state and would wipe it.
 *
 * `take` runs once, as the page starts. It must put what the fields hold into
 * state, and never write to a field: someone may be in the middle of a word,
 * and phone keyboards then add the whole word again.
 */
export function useEarlyInput<T extends HTMLElement>(take: (element: T) => void): RefObject<T | null> {
  const ref = useRef<T>(null);
  const first = useRef(take);

  useLayoutEffect(() => {
    if (ref.current) first.current(ref.current);
  }, []);

  return ref;
}
