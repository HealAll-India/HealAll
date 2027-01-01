import { expect, it, vi } from "vitest";

const getPublicPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/public", () => ({ getPublicPost }));
vi.mock("@/app/posts/[postId]/post-detail-client", () => ({ default: () => null }));

import { generateMetadata } from "@/app/posts/[postId]/page";

const metadata = () => generateMetadata({ params: Promise.resolve({ postId: "p1" }) });

it("previews a shared request, and keeps it out of search", async () => {
  getPublicPost.mockResolvedValue({
    title: "O+ blood needed",
    description: "By 6 PM at AIIMS.",
    category: "urgent",
    urgency: "critical",
    city: "Delhi",
    author: { name: "Meera Nair" }
  });
  const result = await metadata();
  expect(result).toMatchObject({
    title: "O+ blood needed · HealAll",
    description: "Critical · Urgent Help · Delhi. By 6 PM at AIIMS.",
    robots: { index: false, follow: false }
  });
  expect(JSON.stringify(result)).not.toContain("Meera");
});

it("doesn't call a request gone that members can still read, and keeps it out of search", async () => {
  getPublicPost.mockResolvedValue(null);
  expect(await metadata()).toMatchObject({ title: "Help request · HealAll", robots: { index: false } });
});
