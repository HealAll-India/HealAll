import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import ChangelogPage from "@/app/changelog/page";
import { CHANGELOG } from "@/lib/data/changelog";

describe("changelog", () => {
  it("lists entries newest first with unique versions", () => {
    const dates = CHANGELOG.map((e) => e.date);
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(new Set(CHANGELOG.map((e) => e.version)).size).toBe(CHANGELOG.length);
  });

  it("uses no em dashes in public text", () => {
    const text = JSON.stringify(CHANGELOG);
    expect(text).not.toContain("\u2014");
  });

  it("renders every entry with plain tag labels", () => {
    render(<ChangelogPage />);
    expect(screen.getByRole("heading", { name: "Changelog" })).toBeInTheDocument();
    for (const entry of CHANGELOG) {
      expect(screen.getByText(entry.version)).toBeInTheDocument();
    }
    expect(screen.getAllByText("New").length).toBeGreaterThan(0);
  });
});
