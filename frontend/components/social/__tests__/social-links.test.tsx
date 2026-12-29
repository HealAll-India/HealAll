import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { INSTAGRAM_LOGO, INSTAGRAM_URL } from "@/lib/data/social";
import { SocialLinks } from "../social-links";

describe("SocialLinks", () => {
  it("opens Instagram in a new tab, at the plain address", () => {
    render(<SocialLinks />);
    const link = screen.getByRole("link", { name: "Instagram" });
    expect(link).toHaveAttribute("href", "https://www.instagram.com/healallindia");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(new URL(INSTAGRAM_URL).search).toBe("");
  });

  it("sends WhatsApp to the community page, not straight to the group", () => {
    render(<SocialLinks communityIsOpen />);
    expect(screen.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", "/community");
  });

  it("drops WhatsApp when the group link is empty, and keeps Instagram", () => {
    render(<SocialLinks communityIsOpen={false} />);
    expect(screen.queryByRole("link", { name: "WhatsApp" })).toBeNull();
    expect(screen.getByRole("link", { name: "Instagram" })).toBeInTheDocument();
  });

  it("shows Instagram's logo only when we have the official file, and never without the name", () => {
    const { container, rerender } = render(<SocialLinks communityIsOpen={false} instagramLogo={null} />);
    expect(container.querySelector("img")).toBeNull();
    rerender(<SocialLinks communityIsOpen={false} instagramLogo="/instagram.svg" />);
    expect(container.querySelector("img")).toHaveAttribute("src", "/instagram.svg");
    expect(screen.getByRole("link", { name: "Instagram" })).toBeInTheDocument();
    expect(INSTAGRAM_LOGO === null || INSTAGRAM_LOGO.startsWith("/")).toBe(true);
  });
});
