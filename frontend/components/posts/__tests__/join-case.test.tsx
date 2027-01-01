import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { PostCaseInfo, UserInfo } from "@/lib/types/api";

const api = vi.hoisted(() => ({ offerHelp: vi.fn(), withdrawHelp: vi.fn() }));
vi.mock("@/lib/api/cases", () => api);
const users = vi.hoisted(() => ({ addInvite: vi.fn() }));
vi.mock("@/lib/api/users", () => users);

import { JoinCase } from "@/components/posts/join-case";

const onChanged = vi.fn();

function card(overrides: Partial<PostCaseInfo> = {}, seesAddress = false) {
  const myCase: PostCaseInfo = { id: "k1", open: true, helper_status: null, ask_again_at: null, ...overrides };
  return <JoinCase token="t" myCase={myCase} authorName="Asha" seesAddress={seesAddress} onChanged={onChanged} />;
}
const show = (overrides?: Partial<PostCaseInfo>, seesAddress?: boolean) => render(card(overrides, seesAddress));

const button = (name: RegExp) => screen.queryByRole("button", { name });

beforeEach(() => {
  vi.resetAllMocks();
  onChanged.mockResolvedValue(undefined);
  useAuthStore.getState().setSession("t", { id: "me", name: "Me", roles: ["helper"], needs_invite: true } as UserInfo);
});

describe("JoinCase without an invite code", () => {
  const add = (code: string) => {
    fireEvent.change(screen.getByLabelText("Invite code"), { target: { value: code } });
    fireEvent.click(screen.getByRole("button", { name: "Add code" }));
  };

  it("says what's missing and asks for the code instead of offering to join", async () => {
    users.addInvite.mockResolvedValue(undefined);
    show({ needs_invite: true, needs_id: true });
    expect(screen.getByText(/you need an invite code\. visiting also needs a verified id/i)).toBeTruthy();
    expect(button(/ask to join/i)).toBeNull();
    add(" HEAL-ABC123 ");
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(users.addInvite).toHaveBeenCalledWith("t", "HEAL-ABC123");
    expect(useAuthStore.getState().user?.needs_invite).toBe(false);
  });

  it("keeps the code and says why when it can't be used", async () => {
    users.addInvite.mockRejectedValue(new ApiError("Invite code has expired", 410));
    show({ needs_invite: true });
    add("HEAL-OLD123");
    expect((await screen.findByRole("alert")).textContent).toBe("Invite code has expired");
    expect(screen.getByLabelText<HTMLInputElement>("Invite code").value).toBe("HEAL-OLD123");
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("carries on when the code was added already", async () => {
    users.addInvite.mockRejectedValue(new ApiError("You already have an invite", 409));
    show({ needs_invite: true });
    add("HEAL-ABC123");
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("JoinCase", () => {
  it("asks to join, says who decides, and reads the post again", async () => {
    api.offerHelp.mockResolvedValue({});
    show();
    expect(screen.getByText(/asha decides who joins/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /ask to join/i }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(api.offerHelp).toHaveBeenCalledWith("t", "k1");
    expect(screen.getByRole("status").textContent).toBe("Your request to join was sent.");
  });

  it("shows a request as waiting, never as joined, and lets you take it back", async () => {
    api.withdrawHelp.mockResolvedValue({});
    show({ helper_status: "pending" });
    expect(screen.getByText(/the exact address shows here if asha accepts/i)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /open the case/i })).toBeNull();
    expect(button(/ask to join/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /take back/i }));
    // A double tap on "Ask to join" ends up here: it only asks.
    expect(api.withdrawHelp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Take it back" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.withdrawHelp).toHaveBeenCalledWith("t", "k1", "me");
    expect(screen.getByRole("status").textContent).toBe("You've taken back your request.");
  });

  it("doesn't ask again when a second tap lands on Ask to join", async () => {
    api.withdrawHelp.mockResolvedValue({});
    const { rerender } = show({ helper_status: "pending" });
    onChanged.mockImplementation(async () => rerender(card({ helper_status: "withdrawn" })));
    fireEvent.click(screen.getByRole("button", { name: /take back/i }));
    fireEvent.click(screen.getByRole("button", { name: "Take it back" }));
    const ask = await screen.findByRole<HTMLButtonElement>("button", { name: /ask to join/i });
    fireEvent.click(ask);
    await waitFor(() => expect(ask.disabled).toBe(false));
    expect(api.offerHelp).not.toHaveBeenCalled();
    fireEvent.click(ask);
    expect(api.offerHelp).toHaveBeenCalledTimes(1);
  });

  it("doesn't promise the address to someone whose role shows it already", () => {
    show({ helper_status: "pending" }, true);
    expect(screen.getByText("You asked to join. Asha decides.")).toBeTruthy();
  });

  it("links helpers to the case, even once it's closed", () => {
    show({ helper_status: "active", open: false });
    expect(screen.getByRole("link", { name: /open the case/i }).getAttribute("href")).toBe("/cases/k1");
  });

  it("says when you can ask again after a no or being taken off, without a button that can't work", () => {
    show({ helper_status: "declined", ask_again_at: "2027-01-03T10:45:00Z" });
    expect(screen.getByText(/you're not on this case now\. you can ask again from 3 jan/i)).toBeTruthy();
    expect(button(/ask to join/i)).toBeNull();
  });

  it("lets you ask again once the wait is over", () => {
    show({ helper_status: "declined" });
    expect(button(/ask to join/i)).toBeTruthy();
  });

  it("passes on the API's reason when asking fails", async () => {
    api.offerHelp.mockRejectedValue(new ApiError("HealAll is temporarily unavailable.", 503));
    show();
    fireEvent.click(screen.getByRole("button", { name: /ask to join/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("temporarily unavailable");
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("reads the post again when a request is refused, and keeps the reason on screen", async () => {
    api.withdrawHelp.mockRejectedValue(new ApiError("Not on this case, or waiting to join it, any more", 404));
    const { rerender } = show({ helper_status: "pending" });
    onChanged.mockImplementation(async () => rerender(card({ open: false, helper_status: "declined" })));
    fireEvent.click(screen.getByRole("button", { name: /take back/i }));
    fireEvent.click(screen.getByRole("button", { name: "Take it back" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Not on this case");
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(button(/take (it )?back|ask to join/i)).toBeNull();
  });

  it.each([null, "pending", "declined", "withdrawn"] as const)("shows nothing on a closed case when your status is %s", (status) => {
    const { container } = show({ open: false, helper_status: status });
    expect(container.innerHTML).toBe("");
  });
});
