import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/lib/stores/auth-store";
import type { UserInfo } from "@/lib/types/api";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));
vi.mock("@/components/ui/map-picker", () => ({ MapPicker: () => null }));

const cv = vi.hoisted(() => ({ getCommunityQueue: vi.fn(), castCommunityVote: vi.fn() }));
vi.mock("@/lib/api/community-verification", () => cv);
const posts = vi.hoisted(() => ({ getMyPosts: vi.fn() }));
vi.mock("@/lib/api/posts", () => posts);

import CommunityVerifyPage from "@/app/verify/page";

const ITEM = {
  post_id: "p1",
  title: "Groceries for my mother",
  description: "She is unwell and needs groceries this week.",
  category: "on_ground",
  urgency: "normal",
  city: "Gurugram",
  address: null,
  pincode: "122101",
  author: { id: "a1", name: "Asha Rao", verification_level: 1 },
  submitted_at: new Date().toISOString(),
  votes: { approve: 0, reject: 0, needs_info: 0, threshold: 3 },
};

function signIn(level: number) {
  useAuthStore.getState().setSession("t", { id: "me", name: "Ravi", roles: ["helper"], verification_level: level } as unknown as UserInfo);
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.getState().clearSession();
  posts.getMyPosts.mockResolvedValue({ items: [] });
});

describe("Verify requests", () => {
  it("asks someone without an invite code to add one, and doesn't load the list", async () => {
    signIn(1);
    const { user, updateSession } = useAuthStore.getState();
    updateSession({ ...user!, needs_invite: true });
    await act(async () => render(<CommunityVerifyPage />));
    expect(screen.getByRole("link", { name: "Add yours" }).getAttribute("href")).toBe("/profile#invite-code");
    expect(cv.getCommunityQueue).not.toHaveBeenCalled();
  });

  it("lets a verified member approve a request and says how many approvals it has", async () => {
    signIn(1);
    cv.getCommunityQueue.mockResolvedValue({ items: [ITEM], page: 1, total: 1, threshold: 3 });
    cv.castCommunityVote.mockResolvedValue({ post_id: "p1", decision: "approve", new_status: "submitted", votes: { ...ITEM.votes, approve: 1 }, promoted_to_active: false });
    await act(async () => render(<CommunityVerifyPage />));
    fireEvent.change(screen.getByLabelText(/optional note/i), { target: { value: "Looks real" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Approve" })));
    expect(cv.castCommunityVote).toHaveBeenCalledWith("t", "p1", "approve", "Looks real");
    expect(screen.getByRole("status").textContent).toMatch(/1 of 3 approvals/);
    expect(screen.queryByText("Groceries for my mother")).toBeNull();
  });

  it("says when a request goes live", async () => {
    signIn(1);
    cv.getCommunityQueue.mockResolvedValue({ items: [ITEM], page: 1, total: 1, threshold: 3 });
    cv.castCommunityVote.mockResolvedValue({ post_id: "p1", decision: "approve", new_status: "active", votes: { ...ITEM.votes, approve: 3 }, promoted_to_active: true });
    await act(async () => render(<CommunityVerifyPage />));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Approve" })));
    expect(screen.getByRole("status").textContent).toMatch(/now live in the feed/);
  });

  it("shows the API's reason when a vote is refused", async () => {
    signIn(1);
    const { ApiError } = await import("@/lib/api/client");
    cv.getCommunityQueue.mockResolvedValue({ items: [ITEM], page: 1, total: 1, threshold: 3 });
    cv.castCommunityVote.mockRejectedValue(new ApiError("You can't vote on your own request", 403));
    await act(async () => render(<CommunityVerifyPage />));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Reject" })));
    expect(screen.getByRole("alert").textContent).toMatch(/own request/);
  });

  it("asks members who aren't verified yet to confirm their email, and loads nothing", async () => {
    signIn(0);
    await act(async () => render(<CommunityVerifyPage />));
    expect(screen.getByText(/only verified members can vote/i)).toBeTruthy();
    expect(screen.queryByText(/ID verification/i)).toBeNull();
    expect(cv.getCommunityQueue).not.toHaveBeenCalled();
  });

  it("explains an empty list when the member's own requests are waiting", async () => {
    signIn(1);
    cv.getCommunityQueue.mockResolvedValue({ items: [], page: 1, total: 0, threshold: 3 });
    posts.getMyPosts.mockResolvedValue({ items: [{ id: "m1", title: "Mine", status: "submitted", category: "on_ground", urgency: "normal", city: "Gurugram", pincode: "122101", created_at: new Date().toISOString() }] });
    await act(async () => render(<CommunityVerifyPage />));
    expect(await screen.findByText(/1 of your own post/)).toBeTruthy();
  });
});
