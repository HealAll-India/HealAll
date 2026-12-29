import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HomeAbout } from "../home-about";

describe("HomeAbout", () => {
  it("says what HealAll is for and why it asks for a Google account", () => {
    render(<HomeAbout />);
    expect(screen.getByRole("region", { name: "What HealAll is for" })).toBeInTheDocument();
    expect(screen.getByText(/ask for help and offer it/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Why we ask for your Google account" })).toBeInTheDocument();
    expect(screen.getByText(/create your HealAll account and sign you in/)).toBeInTheDocument();
  });

  it("links to the privacy policy given to Google", () => {
    render(<HomeAbout />);
    expect(screen.getByRole("link", { name: "Read the privacy policy" })).toHaveAttribute("href", "/privacy-policy");
  });
});
