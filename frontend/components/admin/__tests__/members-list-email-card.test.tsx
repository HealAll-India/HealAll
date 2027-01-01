import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/lib/stores/auth-store";
import type { UserInfo } from "@/lib/types/api";

const api = vi.hoisted(() => ({ getMembersListEmail: vi.fn(), sendMembersListEmail: vi.fn() }));
vi.mock("@/lib/api/admin", () => api);

import { MembersListEmailCard } from "@/components/admin/members-list-email-card";

const EMAIL = {
  subject: "A subject",
  body: "Hi [first name],\n\nThe whole text.\n",
  to_send: 25,
  sent: 0,
  unsure: 0,
  left_today: 60,
  daily_limit: 60,
  out_of_date: false,
};
const BATCH = { sent: 20, refused: 0, unclear: 0, to_send: 5, left_today: 40 };

async function openConfirm() {
  fireEvent.click(await screen.findByRole("button", { name: "Read it and send" }));
}

describe("MembersListEmailCard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useAuthStore.getState().clearSession();
    useAuthStore.getState().setSession("t1", { id: "u1", name: "Anu" } as UserInfo);
  });

  it("shows nothing until the API has it", async () => {
    api.getMembersListEmail.mockRejectedValue(new Error("404"));
    const { container } = render(<MembersListEmailCard />);
    await waitFor(() => expect(api.getMembersListEmail).toHaveBeenCalled());
    expect(container.innerHTML).toBe("");
  });

  it("shows the whole email and the number before anything is sent", async () => {
    api.getMembersListEmail.mockResolvedValue(EMAIL);
    render(<MembersListEmailCard />);
    await openConfirm();
    expect(screen.getByText("A subject")).toBeTruthy();
    expect(screen.getByText(/The whole text\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send to 25 members" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Don't send" }));
    expect(api.sendMembersListEmail).not.toHaveBeenCalled();
  });

  it("sends batch after batch until nobody is left", async () => {
    api.getMembersListEmail.mockResolvedValueOnce(EMAIL).mockResolvedValue({ ...EMAIL, to_send: 0, sent: 25 });
    api.sendMembersListEmail
      .mockResolvedValueOnce(BATCH)
      .mockResolvedValueOnce({ ...BATCH, sent: 5, to_send: 0, left_today: 35 });
    render(<MembersListEmailCard />);
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Send to 25 members" }));
    expect(await screen.findByText("Sent to 25 members just now.")).toBeTruthy();
    expect(screen.getByText("Sent to 25 members. Nobody is left.")).toBeTruthy();
    expect(api.sendMembersListEmail).toHaveBeenCalledTimes(2);
  });

  it("stops when emails fail, and says it is safe to press again", async () => {
    api.getMembersListEmail.mockResolvedValue(EMAIL);
    api.sendMembersListEmail.mockResolvedValue({ ...BATCH, sent: 1, unclear: 3, to_send: 24 });
    render(<MembersListEmailCard />);
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Send to 25 members" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/3 didn't go through.*Nobody gets it twice/);
    expect(api.sendMembersListEmail).toHaveBeenCalledTimes(1);
  });

  it("says so when the connection drops halfway", async () => {
    api.getMembersListEmail.mockResolvedValue(EMAIL);
    api.sendMembersListEmail.mockResolvedValueOnce(BATCH).mockRejectedValueOnce(new Error("offline"));
    render(<MembersListEmailCard />);
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Send to 25 members" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Nobody gets it twice/);
    expect(screen.getByText("Sent to 20 members just now.")).toBeTruthy();
  });

  it("sends only today's share and leaves the rest for tomorrow", async () => {
    api.getMembersListEmail.mockResolvedValue({ ...EMAIL, to_send: 70 });
    render(<MembersListEmailCard />);
    await openConfirm();
    expect(screen.getByRole("button", { name: "Send to 60 members" })).toBeTruthy();
    expect(screen.getByText(/The other 10 wait until tomorrow/)).toBeTruthy();
  });

  it.each([
    [{ left_today: 0 }, /Today's 60 are used up/],
    [{ out_of_date: true }, /out of date/],
    [{ to_send: 0, sent: 25 }, /Nobody is left/],
  ])("offers no button when it can't send (%o)", async (change, words) => {
    api.getMembersListEmail.mockResolvedValue({ ...EMAIL, ...change });
    render(<MembersListEmailCard />);
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
