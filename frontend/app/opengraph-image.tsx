import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ImageResponse } from "next/og";

export const alt = "HealAll";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The picture WhatsApp and others show for a link to any public page without one of its own. Drawn once, at build time. */
export default async function OgImage() {
  const mark = await readFile(join(process.cwd(), "public/icons/icon-512.png"), "base64");

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          gap: 64,
          background: "linear-gradient(135deg, #15803D 0%, #14532D 100%)",
          color: "#FFFFFF",
          padding: "0 88px",
        }}
      >
        <img src={`data:image/png;base64,${mark}`} alt="" width={280} height={280} style={{ borderRadius: 64 }} />
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontSize: 112 }}>HealAll</div>
          <div style={{ fontSize: 44 }}>Helping in Any Way Possible</div>
          <div style={{ fontSize: 32 }}>healallindia.com</div>
        </div>
      </div>
    ),
    size,
  );
}
