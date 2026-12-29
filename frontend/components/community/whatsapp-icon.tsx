import Image from "next/image";

/**
 * WhatsApp's own logo: `public/whatsapp.svg` is the green digital glyph from
 * Meta's brand site, unchanged. Its brand rules: don't recolour, redraw or add
 * effects, keep clear space around it, and write the word "WhatsApp" next to
 * it, not instead of it.
 */
export function WhatsAppIcon({ size = 24 }: { size?: number }) {
  return <Image src="/whatsapp.svg" alt="" width={size} height={size} unoptimized />;
}
