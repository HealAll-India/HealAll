/**
 * HealAll's WhatsApp group.
 *
 * Anything written here is public: this repository is open, and the link is
 * sent to every visitor. The group has admin approval on, so the link only lets
 * people ask to join: keep approval on for as long as the link is here.
 *
 * While the link is empty, nothing shows anywhere: /community is a 404, and the
 * icon, the home page card, the footer, the Me tab and the sitemap leave it out.
 */
export const COMMUNITY_GROUP_LINK: string = "https://chat.whatsapp.com/KmVCwOVbNXiDg0Khis7Df7";

/**
 * The plain invite address in a WhatsApp group link, without the tracking that
 * WhatsApp adds after the "?", or null if it isn't a group link.
 */
export function whatsappInvite(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "chat.whatsapp.com") return null;
  return /^\/[A-Za-z0-9]{16,32}$/.test(url.pathname) ? `https://chat.whatsapp.com${url.pathname}` : null;
}

/** Whether the community page, and everything that leads to it, is switched on. */
export const COMMUNITY_IS_OPEN: boolean = whatsappInvite(COMMUNITY_GROUP_LINK) !== null;
