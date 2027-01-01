import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/lib/stores/auth-store";
import type { InviteCodeResponse, UserInfo } from "@/lib/types/api";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const api = vi.hoisted(() => ({ listInvites: vi.fn(), createInvite: vi.fn(), revokeInvite: vi.fn() }));
vi.mock("@/lib/api/invites", () => api);
const signup = vi.hoisted(() => ({ getSignupMode: vi.fn(), setInviteRequired: vi.fn(), getPublicSignupMode: vi.fn() }));
vi.mock("@/lib/api/signup-mode", () => signup);

import InvitesPage from "@/app/invites/page";

const future = new Date(Date.now() + 10 * 86400000).toISOString();
const past = new Date(Date.now() - 86400000).toISOString();
const ACTIVE: InviteCodeResponse = { id: "i1", code: "HEAL-ABC123", max_uses: 5, use_count: 2, expires_at: future, created_at: past, is_available: true };
const USED: InviteCodeResponse = { ...ACTIVE, id: "i2", code: "HEAL-USED01", use_count: 5, is_available: false };
const EXPIRED: InviteCodeResponse = { ...ACTIVE, id: "i3", code: "HEAL-OLD001", expires_at: past, is_available: false };

function signIn(roles: string[]) {
  useAuthStore.getState().setSession("t", { id: "me", name: "Asha Rao", roles } as UserInfo);
}

beforeEach(() => {
  vi.clearAllMocks();
  signup.getSignupMode.mockRejectedValue(new Error("not live yet"));
  useAuthStore.getState().clearSession();
});

describe("InvitesPage", () => {
  it("tells members without the admin role it's for admins and calls nothing", async () => {
    signIn(["member"]);
    await act(async () => render(<InvitesPage />));
    expect(screen.getByText("For admins only")).toBeInTheDocument();
    expect(api.listInvites).not.toHaveBeenCalled();
  });

  it("lists codes with plain states instead of raw fields", async () => {
    signIn(["admin"]);
    api.listInvites.mockResolvedValue([ACTIVE, USED, EXPIRED]);
    await act(async () => render(<InvitesPage />));
    expect(screen.getByText("HEAL-ABC123")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Used up")).toBeInTheDocument();
    expect(screen.getByText("Expired")).toBeInTheDocument();
    expect(screen.getByText(/Used 5 of 5/)).toBeInTheDocument();
    expect(screen.queryByText(/use_count/)).not.toBeInTheDocument();
  });

  it("asks before revoking a code", async () => {
    signIn(["admin"]);
    api.listInvites.mockResolvedValue([ACTIVE]);
    api.revokeInvite.mockResolvedValue(undefined);
    await act(async () => render(<InvitesPage />));
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    expect(api.revokeInvite).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes, revoke" })));
    expect(api.revokeInvite).toHaveBeenCalledWith("t", "i1");
  });

  it("shows the new code after creating one", async () => {
    signIn(["head_admin"]);
    api.listInvites.mockResolvedValue([]);
    api.createInvite.mockResolvedValue({ ...ACTIVE, code: "HEAL-NEW999" });
    await act(async () => render(<InvitesPage />));
    expect(screen.getByText("No invite codes yet")).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Create code/ })));
    expect(api.createInvite).toHaveBeenCalledWith("t", 1, 30);
    expect(screen.getByText("HEAL-NEW999")).toBeInTheDocument();
  });
});

describe("Invite links", () => {
  it("copies a sign-up link that fills in the code", async () => {
    signIn(["admin"]);
    api.listInvites.mockResolvedValue([ACTIVE, USED]);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    await act(async () => render(<InvitesPage />));
    expect(screen.getAllByRole("button", { name: /Copy sign-up link/ })).toHaveLength(1);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy sign-up link for HEAL-ABC123" })));
    expect(writeText).toHaveBeenCalledWith("https://healallindia.com/signup?invite=HEAL-ABC123");
  });
});

describe("Who can join", () => {
  const CLOSED = { invite_required: true, changed_at: null, changed_by: null, joined_last_24h: 0, daily_limit: 50, bot_check_on: true };
  const OPEN = { ...CLOSED, invite_required: false, changed_at: past, changed_by: "Asha Rao", joined_last_24h: 7 };

  beforeEach(() => api.listInvites.mockResolvedValue([]));

  it("shows nothing until the API has the switch", async () => {
    signIn(["head_admin"]);
    await act(async () => render(<InvitesPage />));
    expect(screen.queryByText("Who can join")).not.toBeInTheDocument();
  });

  it("asks a head admin before opening sign-up", async () => {
    signIn(["head_admin"]);
    signup.getSignupMode.mockResolvedValue(CLOSED);
    signup.setInviteRequired.mockResolvedValue(OPEN);
    await act(async () => render(<InvitesPage />));
    expect(screen.getByText("Invite code only")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Let people join without a code" }));
    expect(signup.setInviteRequired).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes, open sign-up" })));
    expect(signup.setInviteRequired).toHaveBeenCalledWith("t", false);
    expect(screen.getByText(/7 joined that way/)).toBeInTheDocument();
  });

  it("can't open sign-up before the bot check is on", async () => {
    signIn(["head_admin"]);
    signup.getSignupMode.mockResolvedValue({ ...CLOSED, bot_check_on: false });
    await act(async () => render(<InvitesPage />));
    expect(screen.getByText(/until the bot check is turned on/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Let people join without a code" })).not.toBeInTheDocument();
  });

  it("closes in one press", async () => {
    signIn(["head_admin"]);
    signup.getSignupMode.mockResolvedValue(OPEN);
    signup.setInviteRequired.mockResolvedValue(CLOSED);
    await act(async () => render(<InvitesPage />));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Go back to invite-only" })));
    expect(signup.setInviteRequired).toHaveBeenCalledWith("t", true);
    expect(screen.getByText("Invite code only")).toBeInTheDocument();
  });

  it("lets other admins look but not change it", async () => {
    signIn(["admin"]);
    signup.getSignupMode.mockResolvedValue(CLOSED);
    await act(async () => render(<InvitesPage />));
    expect(screen.getByText("Only a head admin can change this.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Let people join without a code" })).not.toBeInTheDocument();
  });
});
