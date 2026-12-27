import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const users = vi.hoisted(() => ({ blockUser: vi.fn() }));
const moderation = vi.hoisted(() => ({ createReport: vi.fn() }));
vi.mock("@/lib/api/users", () => users);
vi.mock("@/lib/api/moderation", () => moderation);

import { MemberSafety } from "@/components/messages/member-safety";

describe("MemberSafety", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reports the member with the reason picked", async () => {
    moderation.createReport.mockResolvedValue({ id: "r1" });
    render(<MemberSafety token="t1" memberId="u2" name="Meera Iyer" onBlocked={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Report or block Meera Iyer" }));
    fireEvent.click(screen.getByRole("button", { name: /Report Meera/ }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "spam" } });
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));

    await waitFor(() =>
      expect(moderation.createReport).toHaveBeenCalledWith("t1", {
        target_type: "user",
        target_id: "u2",
        reason: "spam",
        description: undefined,
      })
    );
    expect(await screen.findByText(/A moderator will look into this/)).toBeInTheDocument();
  });

  it("blocks only after the member confirms", async () => {
    users.blockUser.mockResolvedValue({ message: "ok" });
    const onBlocked = vi.fn();
    render(<MemberSafety token="t1" memberId="u2" name="Meera Iyer" onBlocked={onBlocked} />);

    fireEvent.click(screen.getByRole("button", { name: "Report or block Meera Iyer" }));
    fireEvent.click(screen.getByRole("button", { name: /Block Meera/ }));
    expect(users.blockUser).not.toHaveBeenCalled();
    expect(screen.getByText(/this chat will close/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Block Meera" }));
    await waitFor(() => expect(users.blockUser).toHaveBeenCalledWith("t1", "u2"));
    expect(onBlocked).toHaveBeenCalled();
  });
});
