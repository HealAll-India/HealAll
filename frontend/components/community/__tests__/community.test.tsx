import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { COMMUNITY_GROUP_LINK, COMMUNITY_IS_OPEN, whatsappInvite } from "@/lib/data/community";
import { CommunityPage } from "../community-page";
import { HomeCommunity } from "../home-community";

const CODE = "PlaceholderInvite00000";
const INVITE = `https://chat.whatsapp.com/${CODE}`;

vi.mock("@/lib/api/public", () => ({ getAnnouncements: vi.fn().mockResolvedValue(null), getPublicFeed: vi.fn().mockResolvedValue(null) }));

describe("whatsappInvite", () => {
  it.each([INVITE, ` ${INVITE} `, `${INVITE}?s=sh&p=a&iam=2`, `${INVITE}#x`])("reads the invite from %j", (link) => {
    expect(whatsappInvite(link)).toBe(INVITE);
  });

  it.each([
    "",
    "not a link",
    CODE,
    `http://chat.whatsapp.com/${CODE}`,
    `https://chat.whatsapp.com.example.com/${CODE}`,
    `https://example.com/${CODE}`,
    "https://chat.whatsapp.com/",
    `${INVITE}/more`,
    "https://wa.me/919999999999",
  ])("refuses %j", (link) => {
    expect(whatsappInvite(link)).toBeNull();
  });
});

describe("the group link", () => {
  it("is either empty or a plain invite with no tracking", () => {
    expect(COMMUNITY_GROUP_LINK === "" || whatsappInvite(COMMUNITY_GROUP_LINK) === COMMUNITY_GROUP_LINK).toBe(true);
    expect(COMMUNITY_IS_OPEN).toBe(COMMUNITY_GROUP_LINK !== "");
  });
});

describe("CommunityPage", () => {
  it("warns about phone numbers on the join button itself", () => {
    render(<CommunityPage invite={INVITE} />);
    const join = screen.getByRole("link", { name: "Join on WhatsApp" });
    expect(join).toHaveAttribute("href", INVITE);
    expect(join).toHaveAttribute("rel", "noopener noreferrer");
    expect(join).toHaveAccessibleDescription(/others in the group will see your phone number/i);
  });

  it("says HealAll never asks for money, is 18+, and doesn't promise an account", () => {
    render(<CommunityPage invite={INVITE} />);
    expect(screen.getByText(/HealAll will never ask you for money/)).toBeInTheDocument();
    expect(screen.getByText(/adults, 18 and over/)).toHaveTextContent(/sign up for HealAll separately/);
    expect(document.body.textContent).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("while the group link is empty or set", () => {
  afterEach(() => {
    vi.doUnmock("@/lib/data/community");
    vi.resetModules();
  });

  async function load(link: string) {
    vi.resetModules();
    const real = await vi.importActual<typeof import("@/lib/data/community")>("@/lib/data/community");
    vi.doMock("@/lib/data/community", () => ({
      ...real,
      COMMUNITY_GROUP_LINK: link,
      COMMUNITY_IS_OPEN: real.whatsappInvite(link) !== null,
    }));
    const [page, sitemap] = await Promise.all([import("@/app/community/page"), import("@/app/sitemap")]);
    return { page, urls: (await sitemap.default()).map((entry) => entry.url) };
  }

  it("is a 404 with no trace in the sitemap when empty", async () => {
    const { page, urls } = await load("");
    expect(() => page.default()).toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(page.metadata).toEqual({});
    expect(urls).not.toContain("https://healallindia.com/community");
  });

  it("opens and joins the sitemap when set", async () => {
    const { page, urls } = await load(INVITE);
    expect(() => page.default()).not.toThrow();
    expect(urls).toContain("https://healallindia.com/community");
  });

  it("shows the home page card only when open", () => {
    const { container, rerender } = render(<HomeCommunity open={false} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<HomeCommunity open />);
    expect(screen.getByRole("link", { name: /community page/i })).toHaveAttribute("href", "/community");
  });
});
