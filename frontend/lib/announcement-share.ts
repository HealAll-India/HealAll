import type { Announcement } from "@/lib/types/api";

export const ANNOUNCEMENTS_ADDRESS = "healallindia.com/announcements";

type Shared = Pick<Announcement, "id" | "title" | "body">;

/** The announcement's own page. Always the live site, with nothing in it about who shared it. */
export function announcementUrl(id: string): string {
  return `https://${ANNOUNCEMENTS_ADDRESS}/${id}`;
}

/**
 * The start of an announcement, ending at a whole word. Stops before the first
 * link: WhatsApp previews the first link in a message, and in a picture a link
 * can't be tapped.
 */
export function excerpt(body: string, max: number): string {
  const whole = body.trim().replace(/\n{3,}/g, "\n\n");
  const plain = whole.split(/https?:\/\//i)[0].trimEnd();
  const letters = Array.from(plain);
  if (letters.length <= max) return plain === whole || !plain ? plain : `${plain}…`;
  const cut = letters.slice(0, max).join("");
  // Back to the last space, unless that would lose most of it.
  const space = cut.search(/\s\S*$/);
  return `${(space > cut.length / 2 ? cut.slice(0, space) : cut).trimEnd().replace(/[.,;:]+$/, "")}…`;
}

/** Opens WhatsApp with the message written; the person picks who gets it. */
export function whatsAppShareLink(item: Shared): string {
  const text = [item.title, excerpt(item.body, 200), announcementUrl(item.id)].filter(Boolean).join("\n\n");
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
