"use client";

import { SpeedInsights } from "@vercel/speed-insights/next";
import type { ComponentProps } from "react";

type BeforeSend = NonNullable<ComponentProps<typeof SpeedInsights>["beforeSend"]>;

/**
 * Left alone, the measurement carries the whole address of the page: which
 * case or chat, and an invite code after the "?". Vercel gets the kind of page
 * instead, like "/cases/[caseId]". The privacy policy calls this anonymous.
 */
const onlyKindOfPage: BeforeSend = (event) => {
  const { origin, pathname } = new URL(event.url);
  return { ...event, url: origin + (event.route ?? pathname) };
};

/** Measures how fast pages are, for Vercel Speed Insights. Shows nothing. */
export function PageSpeed() {
  return <SpeedInsights beforeSend={onlyKindOfPage} />;
}
