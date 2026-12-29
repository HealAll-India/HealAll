import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { INSTAGRAM_URL } from "@/lib/data/social";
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

  it("shows both logos at the same size, next to the names", () => {
    const { container } = render(<SocialLinks communityIsOpen />);
    const logos = [...container.querySelectorAll("img")];
    expect(logos.map((logo) => logo.getAttribute("src"))).toEqual(["/instagram.png", "/whatsapp.svg"]);
    for (const logo of logos) {
      expect(logo).toHaveAttribute("width", "30");
      expect(logo).toHaveAttribute("alt", "");
    }
  });
});
