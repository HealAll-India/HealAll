import { expect, it, vi } from "vitest";

const getPublicPostForMeta = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/public", () => ({ getPublicPost: vi.fn(), getPublicPostForMeta }));
vi.mock("@/app/posts/[postId]/post-detail-client", () => ({ default: () => null }));

import { generateMetadata } from "@/app/posts/[postId]/page";

const metadata = () => generateMetadata({ params: Promise.resolve({ postId: "p1" }) });

it("doesn't call a request gone that members can still read, but keeps it out of search", async () => {
  getPublicPostForMeta.mockResolvedValue({ post: null, status: 404 });
  expect(await metadata()).toMatchObject({ title: "Help request · HealAll", robots: { index: false } });
});

it("never asks search engines to drop a request over a passing failure", async () => {
  getPublicPostForMeta.mockResolvedValue({ post: null, status: 503 });
  expect(await metadata()).not.toHaveProperty("robots");
});
