import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const users = vi.hoisted(() => ({
  listBlockedUsers: vi.fn(),
  getPublicProfile: vi.fn(),
  unblockUser: vi.fn(),
}));
vi.mock("@/lib/api/users", () => users);

import { BlockedMembersCard } from "@/components/profile/blocked-members-card";

describe("BlockedMembersCard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows nothing when no one is blocked", async () => {
    users.listBlockedUsers.mockResolvedValue([]);
    const { container } = render(<BlockedMembersCard token="t1" />);
    await waitFor(() => expect(users.listBlockedUsers).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("lists blocked members by name and unblocks one", async () => {
    users.listBlockedUsers.mockResolvedValue([{ id: "b1", blocked_user_id: "u2", blocked_at: "2026-12-20T10:00:00Z" }]);
    users.getPublicProfile.mockResolvedValue({ id: "u2", name: "Meera Iyer", avatar_url: null });
    users.unblockUser.mockResolvedValue(undefined);
    render(<BlockedMembersCard token="t1" />);

    expect(await screen.findByText("Meera Iyer")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Unblock" }));
    await waitFor(() => expect(users.unblockUser).toHaveBeenCalledWith("t1", "u2"));
    await waitFor(() => expect(screen.queryByText("Meera Iyer")).not.toBeInTheDocument());
  });
});
