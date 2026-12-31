import type { Metadata } from "next";

/** 1200 × 630, drawn by app/opengraph-image.tsx. */
const SHARE_PICTURE = { url: "/opengraph-image", width: 1200, height: 630, alt: "HealAll" };

/**
 * What search engines and link previews are told about a public page: its own
 * title, description and address. Without this a page is previewed as the home
 * page, and a second address for it (www, ?utm=...) can be listed instead.
 */
export function publicPage({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, siteName: "HealAll", locale: "en_IN", type: "website", images: [SHARE_PICTURE] },
    twitter: { card: "summary_large_image", title, description, images: [SHARE_PICTURE] },
  };
}
