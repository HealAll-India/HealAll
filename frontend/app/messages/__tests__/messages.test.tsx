import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { ConversationResponse, IncomingRequest, UserInfo } from "@/lib/types/api";

vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const api = vi.hoisted(() => ({
  listConversations: vi.fn(),
  listIncomingRequests: vi.fn(),
  acceptConsent: vi.fn(),
  declineConsent: vi.fn(),
}));
vi.mock("@/lib/api/messages", () => api);
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import MessagesPage from "@/app/messages/page";

const ME = { id: "me", name: "Priya Sharma" } as UserInfo;

function conversation(overrides: Partial<ConversationResponse>): ConversationResponse {
  return {
    id: "c1",
    consent_id: "k1",
    user_a: "me",
    user_b: "them",
    ended_at: null,
    created_at: new Date().toISOString(),
    other_member: { id: "them", name: "Arjun Rao", avatar_url: null },
    last_message: null,
    ...overrides,
  };
}

function incoming(overrides: Partial<IncomingRequest> = {}): IncomingRequest {
  return {
    id: "r1",
    from_member: { id: "h1", name: "Rahul Verma", avatar_url: null, verification_level: 1 },
    post_id: "p1",
    post_title: "Groceries for my neighbour",
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.listIncomingRequests.mockResolvedValue([]);
  useAuthStore.getState().clearSession();
  useAuthStore.getState().setSession("t", ME);
});

describe("MessagesPage", () => {
  it("names who each conversation is with and previews the latest message", async () => {
    api.listConversations.mockResolvedValue([
      conversation({
        id: "c1",
        last_message: { body: "See you at 5", sender_id: "them", created_at: new Date().toISOString() },
      }),
      conversation({
        id: "c2",
        other_member: { id: "x", name: "Meera Iyer", avatar_url: null },
        last_message: { body: "Thanks!", sender_id: "me", created_at: new Date().toISOString() },
      }),
    ]);
    render(<MessagesPage />);

    const list = await screen.findByRole("list", { name: "Conversations" });
    const [first, second] = within(list).getAllByRole("link");
    expect(first.getAttribute("href")).toBe("/messages/c1");
    expect(first.textContent).toContain("Arjun Rao");
    expect(first.textContent).toContain("See you at 5");
    expect(second.textContent).toContain("Meera Iyer");
    expect(second.textContent).toContain("You: Thanks!");
    // The old list showed a cut-off id instead of a name.
    expect(list.textContent).not.toMatch(/User [0-9a-f]/);
  });

  it("invites a first hello when a conversation has no messages", async () => {
    api.listConversations.mockResolvedValue([conversation({})]);
    render(<MessagesPage />);
    expect(await screen.findByText(/no messages yet/i)).toBeTruthy();
  });

  it("shows a blocked conversation as unavailable instead of linking to a thread the API refuses", async () => {
    api.listConversations.mockResolvedValue([conversation({ blocked: true, last_message: null })]);
    render(<MessagesPage />);

    expect(await screen.findByText("This conversation is no longer available.")).toBeTruthy();
    expect(screen.queryByText(/say hello/i)).toBeNull();
    expect(within(screen.getByRole("list", { name: "Conversations" })).queryByRole("link")).toBeNull();
  });

  it("explains what will appear when there are no conversations", async () => {
    api.listConversations.mockResolvedValue([]);
    render(<MessagesPage />);
    expect(await screen.findByRole("heading", { name: /no conversations yet/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /browse open requests/i }).getAttribute("href")).toBe("/feed");
  });

  it("offers to try again when loading fails", async () => {
    api.listConversations
      .mockRejectedValueOnce(new ApiError("HealAll is temporarily unavailable.", 503))
      .mockResolvedValueOnce([conversation({})]);
    render(<MessagesPage />);

    expect((await screen.findByRole("alert")).textContent).toContain("temporarily unavailable");
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByRole("list", { name: "Conversations" })).toBeTruthy();
    expect(api.listConversations).toHaveBeenCalledTimes(2);
  });

  it("lists message requests with what they're about, and opens the chat on Accept", async () => {
    api.listConversations.mockResolvedValue([]);
    api.listIncomingRequests.mockResolvedValue([incoming()]);
    api.acceptConsent.mockResolvedValue(conversation({ id: "c9" }));
    render(<MessagesPage />);

    const list = await screen.findByRole("list", { name: "Message requests" });
    expect(within(list).getByText("Rahul Verma")).toBeInTheDocument();
    expect(within(list).getByRole("link", { name: "Groceries for my neighbour" })).toHaveAttribute("href", "/posts/p1");
    expect(screen.queryByText("No conversations yet")).not.toBeInTheDocument();

    fireEvent.click(within(list).getByRole("button", { name: "Accept" }));
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/messages/c9"));
    expect(api.acceptConsent).toHaveBeenCalledWith("t", "r1");
  });

  it("doesn't say that someone who needs help offers it", async () => {
    api.listConversations.mockResolvedValue([]);
    api.listIncomingRequests.mockResolvedValue([incoming({ sent_by_author: true })]);
    render(<MessagesPage />);
    const list = await screen.findByRole("list", { name: "Message requests" });
    expect(within(list).getByText(/wants to talk about/i)).toHaveTextContent("Wants to talk about Groceries for my neighbour");
  });

  it("removes a request on Decline", async () => {
    api.listConversations.mockResolvedValue([]);
    api.listIncomingRequests.mockResolvedValue([incoming({ post_id: null, post_title: null })]);
    api.declineConsent.mockResolvedValue({});
    render(<MessagesPage />);

    const list = await screen.findByRole("list", { name: "Message requests" });
    expect(within(list).getByText("Would like to message you")).toBeInTheDocument();
    fireEvent.click(within(list).getByRole("button", { name: "Decline" }));
    await vi.waitFor(() => expect(screen.queryByRole("list", { name: "Message requests" })).not.toBeInTheDocument());
    expect(api.declineConsent).toHaveBeenCalledWith("t", "r1");
  });
});
