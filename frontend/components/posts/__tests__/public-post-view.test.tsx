import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const getPublicPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/public", () => ({ getPublicPost }));

import { PublicPostView } from "@/components/posts/public-post-view";

it("shows a visitor the request and its city, never who asked, and the way in", async () => {
  // Even if the API sent a name, the page must not show it.
  getPublicPost.mockResolvedValue({
    id: "p1",
    title: "O+ blood needed",
    description: "By 6 PM at AIIMS.",
    category: "urgent",
    urgency: "critical",
    city: "Delhi",
    status: "active",
    helper_count: 2,
    author: { name: "Meera Nair" },
    created_at: "2026-12-31T10:00:00Z"
  });
  const { container } = render(<PublicPostView postId="p1" />);

  expect(await screen.findByText("O+ blood needed")).toBeInTheDocument();
  expect(screen.getByText("Delhi")).toBeInTheDocument();
  expect(container).not.toHaveTextContent("Meera");
  for (const link of screen.getAllByRole("link", { name: "Sign in" })) {
    expect(link).toHaveAttribute("href", "/login?next=%2Fposts%2Fp1");
  }
});

it("says so when a request isn't open to visitors", async () => {
  getPublicPost.mockResolvedValue(null);
  render(<PublicPostView postId="p1" />);
  expect(await screen.findByText("Post unavailable")).toBeInTheDocument();
});
