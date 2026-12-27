import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import NotFound from "../not-found";
import RouteError from "../error";

describe("not-found page", () => {
  it("explains the page is missing and links back", () => {
    render(<NotFound />);
    expect(screen.getByRole("heading", { name: /couldn't find that page/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open requests" })).toHaveAttribute("href", "/feed");
    expect(screen.getByRole("link", { name: "HealAll home" })).toHaveAttribute("href", "/");
  });
});

describe("route error page", () => {
  it("offers a retry", () => {
    const reset = vi.fn();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<RouteError error={new Error("boom")} reset={reset} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledOnce();
    spy.mockRestore();
  });
});
