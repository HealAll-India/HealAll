import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ImageResponse } from "next/og";

import { findAnnouncement } from "@/lib/api/public";
import { ANNOUNCEMENTS_LIVE, ANNOUNCEMENTS_PUBLIC } from "@/lib/data/announcements";

export const alt = "News from the HealAll team";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** What the picture's typeface and layout engine can draw. They can't shape Hindi, so its title stays in the preview's text. */
const DRAWABLE = /^[\u0020-\u024F\u2010-\u2026]+$/;

interface RouteParams {
  params: Promise<{ id: string }>;
}

/** The preview picture WhatsApp and others show for an announcement's link. */
export default async function OgImage({ params }: RouteParams) {
  const item = ANNOUNCEMENTS_LIVE && ANNOUNCEMENTS_PUBLIC ? await findAnnouncement((await params).id) : "gone";
  const own = typeof item === "object" && DRAWABLE.test(item.title) ? item.title : null;
  const title = own ?? alt;
  const mark = await readFile(join(process.cwd(), "public/icons/icon-192.png"), "base64");

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "linear-gradient(135deg, #15803D 0%, #14532D 100%)",
          color: "#FFFFFF",
          padding: "60px 72px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <img src={`data:image/png;base64,${mark}`} alt="" width={76} height={76} style={{ borderRadius: 18 }} />
          <div style={{ fontSize: 44 }}>HealAll</div>
        </div>
        <div style={{ display: "flex", fontSize: title.length > 70 ? 60 : 76, lineHeight: 1.15, wordBreak: "break-word" }}>
          {title}
        </div>
        <div style={{ display: "flex", fontSize: 32 }}>{own ? `${alt} · healallindia.com` : "healallindia.com"}</div>
      </div>
    ),
    // An edited title should reach new previews soon; the default would keep the picture for a year.
    { ...size, headers: { "Cache-Control": "public, max-age=300" } },
  );
}
