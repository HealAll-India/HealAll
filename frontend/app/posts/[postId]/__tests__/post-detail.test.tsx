import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { PostResponse, UserInfo } from "@/lib/types/api";

const api = vi.hoisted(() => ({ getPost: vi.fn(), listComments: vi.fn(), createComment: vi.fn(), offerHelp: vi.fn(), withdrawHelp: vi.fn() }));
vi.mock("@/lib/api/posts", () => ({ getPost: api.getPost }));
vi.mock("@/lib/api/comments", () => ({ listComments: api.listComments, createComment: api.createComment }));
vi.mock("@/lib/api/cases", () => ({ offerHelp: api.offerHelp, withdrawHelp: api.withdrawHelp }));
vi.mock("@/components/ui/map-picker", () => ({ MapPicker: () => null }));
vi.mock("next/navigation", () => ({ useParams: () => ({ postId: "p1" }) }));

import PostDetailClient from "@/app/posts/[postId]/post-detail-client";

const ME = { id: "me", name: "Ravi", roles: ["helper"] } as UserInfo;

const post: PostResponse = {
  id: "p1",
  title: "Groceries for my neighbour",
  description: "Rice and milk, please.",
  category: "on_ground",
  urgency: "normal",
  city: "Pune",
  location_precision: "area",
  status: "active",
  author: { id: "asha", name: "Asha Rao", verification_level: 1 } as PostResponse["author"],
  case: { id: "k1", open: true, helper_status: null, ask_again_at: null },
  created_at: "2026-12-27T10:00:00Z",
  updated_at: "2026-12-27T10:00:00Z",
};

beforeEach(() => {
  vi.resetAllMocks();
  api.getPost.mockResolvedValue(post);
  api.listComments.mockResolvedValue([]);
  useAuthStore.getState().setSession("t", ME);
});

describe("PostDetailClient", () => {
  it("tells an accepted helper to verify an ID before the exact address shows", async () => {
    api.getPost.mockResolvedValue({
      ...post,
      pincode: "411001",
      author: { ...post.author, id_verified: false },
      case: { ...post.case!, helper_status: "active", needs_id: true },
    });
    render(<PostDetailClient />);
    expect((await screen.findByRole("link", { name: /verify your id/i })).getAttribute("href")).toBe("/verify-id");
    expect(screen.getByText(/you'll see the exact address once your id is verified/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /open the case/i })).toBeTruthy();
    expect(screen.queryByText(/you can see the exact address/i)).toBeNull();
    // What wasn't checked about the author, and that it isn't held against them.
    fireEvent.click(screen.getByRole("button", { name: "ID not checked" }));
    expect(screen.getByRole("note").textContent).toContain("Nobody needs one to ask for help");
  });

  it("lets someone without an ID ask to join, and says nothing about IDs while checks are off", async () => {
    api.getPost.mockResolvedValue({ ...post, author: { ...post.author, id_verified: true }, case: { ...post.case!, needs_id: true } });
    const { unmount } = render(<PostDetailClient />);
    expect(((await screen.findByRole("button", { name: /ask to join/i })) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText(/you can join without an id/i)).toBeTruthy();
    unmount();

    api.getPost.mockResolvedValue({ ...post, author: { ...post.author, id_verified: null } });
    render(<PostDetailClient />);
    await screen.findByRole("button", { name: /ask to join/i });
    expect(screen.queryByText(/verified\.$|\bID\b/)).toBeNull();
  });

  it("offers to join the case, but never on your own request", async () => {
    const { unmount } = render(<PostDetailClient />);
    expect(await screen.findByRole("button", { name: /ask to join/i })).toBeTruthy();
    unmount();

    useAuthStore.getState().setSession("t", { ...ME, id: "asha" });
    render(<PostDetailClient />);
    await screen.findByRole("heading", { name: post.title });
    expect(screen.queryByRole("button", { name: /ask to join/i })).toBeNull();
  });

  it("lets someone without an invite code read, and write only on their own request", async () => {
    const newcomer = { ...ME, needs_invite: true };
    useAuthStore.getState().setSession("t", newcomer);
    api.getPost.mockResolvedValue({ ...post, case: { ...post.case!, needs_invite: true } });
    const { unmount } = render(<PostDetailClient />);
    expect(await screen.findByLabelText("Invite code")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add yours" }).getAttribute("href")).toBe("/profile#invite-code");
    expect(screen.queryByRole("button", { name: /i can help|post comment|ask to join/i })).toBeNull();
    unmount();

    useAuthStore.getState().setSession("t", { ...newcomer, id: "asha" });
    render(<PostDetailClient />);
    expect(await screen.findByRole("button", { name: "Post comment" })).toBeTruthy();
    expect(screen.queryByLabelText("Invite code")).toBeNull();
  });

  it("doesn't ask for help on a request that's closed, but keeps its comments", async () => {
    api.getPost.mockResolvedValue({ ...post, status: "resolved", case: { ...post.case, open: false } });
    render(<PostDetailClient />);
    expect(await screen.findByText("Resolved")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /i can help/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /ask to join/i })).toBeNull();
    expect(screen.getByRole("heading", { name: /comments/i })).toBeTruthy();
  });

  it("still shows why asking was refused when the sign-in renewed meanwhile", async () => {
    let refuse: (reason: ApiError) => void = () => {};
    api.offerHelp.mockImplementation(() => new Promise((_resolve, reject) => { refuse = reject; }));
    render(<PostDetailClient />);
    fireEvent.click(await screen.findByRole("button", { name: /ask to join/i }));

    // The API client renews an expired sign-in before it sends the request.
    act(() => useAuthStore.getState().setSession("t2", ME));
    expect(screen.getByRole("heading", { name: post.title })).toBeTruthy();
    await act(async () => refuse(new ApiError("You can't offer help on this case", 403)));
    expect((await screen.findByRole("alert")).textContent).toContain("You can't offer help on this case");
  });

  it("shows a comment once when the sign-in renewed while it was sent", async () => {
    const mine = { id: "c1", post_id: "p1", body: "I can bring rice.", author: post.author, created_at: post.created_at };
    let sent: (c: unknown) => void = () => {};
    api.createComment.mockImplementation(() => new Promise((resolve) => { sent = resolve; }));
    render(<PostDetailClient />);
    await screen.findByRole("heading", { name: post.title });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: mine.body } });
    fireEvent.submit(screen.getByRole("textbox").closest("form")!);

    api.listComments.mockResolvedValue([mine]);
    await act(async () => useAuthStore.getState().setSession("t2", ME));
    await act(async () => sent(mine));
    expect(screen.getAllByText(mine.body)).toHaveLength(1);
    // Read again with the sign-in they have now.
    expect(api.listComments).toHaveBeenLastCalledWith("t2", "p1");
  });

  it("keeps the comments when reading them again fails", async () => {
    const comment = (id: string, body: string) => ({ id, post_id: "p1", body, author: post.author, created_at: post.created_at });
    api.listComments.mockResolvedValueOnce([comment("c0", "Which street?")]);
    api.createComment.mockResolvedValue(comment("c1", "I can bring rice."));
    render(<PostDetailClient />);
    await screen.findByText("Which street?");
    const offline = new ApiError("We can't reach HealAll.", 0);
    api.getPost.mockRejectedValue(offline);
    api.listComments.mockRejectedValue(offline);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "I can bring rice." } });
    fireEvent.submit(screen.getByRole("textbox").closest("form")!);
    expect((await screen.findByRole("alert")).textContent).toContain("can't reach");
    expect(screen.getByText("Which street?")).toBeTruthy();
    expect(screen.getByText("I can bring rice.")).toBeTruthy();
  });

  it("keeps the comments, without an error, when only reading them again fails", async () => {
    const comment = (id: string, body: string) => ({ id, post_id: "p1", body, author: post.author, created_at: post.created_at });
    api.listComments.mockResolvedValueOnce([comment("c0", "Which street?")]).mockRejectedValue(new ApiError("Try later.", 503));
    api.createComment.mockResolvedValue(comment("c1", "I can bring rice."));
    render(<PostDetailClient />);
    await screen.findByText("Which street?");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "I can bring rice." } });
    await act(async () => fireEvent.submit(screen.getByRole("textbox").closest("form")!));
    expect(api.listComments).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Which street?")).toBeTruthy();
    expect(screen.getByText("I can bring rice.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says so when the comments never loaded", async () => {
    api.listComments.mockRejectedValue(new ApiError("Try later.", 503));
    render(<PostDetailClient />);
    expect((await screen.findByRole("alert")).textContent).toContain("Try later.");
    expect(screen.queryByText(/no comments yet/i)).toBeNull();
  });

  it("clears the request at once when another member signs in", async () => {
    render(<PostDetailClient />);
    await screen.findByRole("heading", { name: post.title });
    api.getPost.mockImplementation(() => new Promise(() => {}));
    act(() => useAuthStore.getState().setSession("t2", { ...ME, id: "someone-else" }));
    expect(screen.queryByRole("heading", { name: post.title })).toBeNull();
  });
});
