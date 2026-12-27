import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TermsConsent } from "../terms-consent";

describe("TermsConsent", () => {
  it("is a required box that links to the terms and guidelines", () => {
    render(<form><TermsConsent /></form>);
    const box = screen.getByRole("checkbox", { name: /18 or over and I agree/i });
    expect(box).toBeRequired();
    expect(box).not.toBeChecked();
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: "Community guidelines" })).toHaveAttribute("href", "/#community-guidelines");
  });
});
