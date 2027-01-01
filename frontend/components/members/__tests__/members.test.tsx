import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MemberCard, MemberListPage, UserInfo } from "@/lib/types/api";

vi.mock("next/image", () => ({ default: () => null }));
const api = vi.hoisted(() => ({ apiGet: vi.fn(), apiPatch: vi.fn(async () => ({})), apiPost: vi.fn(async () => ({})), apiDelete: vi.fn(async () => undefined) }));
vi.mock("@/lib/api/client", async (original) => ({ ...(await original<object>()), ...api }));

import { MembersPage } from "@/components/members/members-page";
import { ApiError } from "@/lib/api/client";
import { MEMBERS_KEPT_MS, forgetMembers, listMembers } from "@/lib/api/members";
import { blockUser, updatePrivacy } from "@/lib/api/users";
import { MEMBER_TAGS } from "@/lib/data/members";
import { useAuthStore } from "@/lib/stores/auth-store";

function member(name: string, extra: Partial<MemberCard> = {}): MemberCard {
  return { name, avatar_url: null, city: "Mumbai, Maharashtra", skills: [], verification_level: 1, member_tag: null, is_you: false, ...extra };
}
function page(items: MemberCard[], extra: Partial<MemberListPage> = {}): MemberListPage {
  return { items, next_cursor: null, you_are_listed: true, cities: ["Delhi, Delhi", "Mumbai, Maharashtra"], skills: ["Driving", "Hindi"], ...extra };
}
const PRIYA = { id: "u1", name: "Priya" } as UserInfo;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  forgetMembers();
  useAuthStore.getState().clearSession();
  useAuthStore.getState().setSession("t1", PRIYA);
});

describe("MembersPage", () => {
  it("asks visitors to sign in and loads nothing", () => {
    useAuthStore.getState().clearSession();
    render(<MembersPage />);
    expect(screen.getByText(/sign in to continue/i)).toBeTruthy();
    expect(api.apiGet).not.toHaveBeenCalled();
  });

  it("asks for an invite code first, then shows the list once one is added", async () => {
    useAuthStore.getState().updateSession({ ...PRIYA, needs_invite: true });
    api.apiGet.mockResolvedValue(page([member("Asha")]));
    render(<MembersPage />);
    expect(screen.getByText(/you need an invite code to see/i)).toBeTruthy();
    expect(api.apiGet).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Invite code"), { target: { value: "HEAL-ABC123" } });
    fireEvent.click(screen.getByRole("button", { name: "Add code" }));
    expect(await screen.findByText("Asha")).toBeTruthy();
  });

  it("shows each member, keeping their own tag apart from HealAll's badge", async () => {
    api.apiGet.mockResolvedValue(page([
      member("Asha", { skills: ["A", "B", "C", "D", "E", "F"], member_tag: "student", is_you: true }),
      member("Bala", { city: null, member_tag: "something_new" }),
    ]));
    render(<MembersPage />);
    const [asha, bala] = (await screen.findAllByText(/^(Asha|Bala)$/)).map((el) => el.closest("li") as HTMLElement);
    expect(within(asha).getByText("You")).toBeTruthy();
    expect(within(asha).getByText("+2 more")).toBeTruthy();
    expect(within(asha).getByText("Student").closest(".member-tag")?.textContent).toBe("Their own tag: Student");
    expect(within(asha).getByRole("button", { name: "Verified" }).textContent).not.toContain("Student");
    expect(within(bala).queryByText(/Mumbai/)).toBeNull();
    expect(bala.querySelector(".member-tag")).toBeNull();
  });

  it("adds the next page below, then filters from the start", async () => {
    api.apiGet.mockResolvedValueOnce(page([member("Asha")], { next_cursor: "c1" }));
    render(<MembersPage />);
    api.apiGet.mockResolvedValueOnce(page([member("Bala")], { cities: null, skills: null }));
    fireEvent.click(await screen.findByRole("button", { name: /show more members/i }));
    await screen.findByText("Bala");
    expect(screen.getByText("Asha")).toBeTruthy();
    expect(api.apiGet).toHaveBeenLastCalledWith("/v1/members", { token: "t1", query: { city: "", skill: "", cursor: "c1" } });
    expect(screen.queryByRole("button", { name: /show more/i })).toBeNull();

    api.apiGet.mockResolvedValueOnce(page([member("Chitra")]));
    fireEvent.change(screen.getByLabelText("Skill"), { target: { value: "Hindi" } });
    await screen.findByText("Chitra");
    expect(screen.queryByText("Asha")).toBeNull();
    expect(api.apiGet).toHaveBeenLastCalledWith("/v1/members", { token: "t1", query: { city: "", skill: "Hindi", cursor: undefined } });
  });

  it("ignores a slow answer to a filter already changed", async () => {
    let slow: (value: MemberListPage) => void = () => {};
    api.apiGet.mockResolvedValueOnce(page([member("Asha")]));
    render(<MembersPage />);
    await screen.findByText("Asha");
    api.apiGet.mockReturnValueOnce(new Promise((resolve) => { slow = resolve; }));
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Delhi, Delhi" } });
    api.apiGet.mockResolvedValueOnce(page([member("Newer")]));
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Mumbai, Maharashtra" } });
    await screen.findByText("Newer");
    await act(async () => slow(page([member("Older")])));
    expect(screen.queryByText("Older")).toBeNull();
  });

  it("keeps the list when the next page fails, and tries that page again", async () => {
    api.apiGet.mockResolvedValueOnce(page([member("Asha")], { next_cursor: "c1" }));
    render(<MembersPage />);
    api.apiGet.mockRejectedValueOnce(new ApiError("Too many attempts.", 429));
    fireEvent.click(await screen.findByRole("button", { name: /show more members/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("Too many attempts.");
    expect(screen.getByText("Asha")).toBeTruthy();
    api.apiGet.mockResolvedValueOnce(page([member("Bala")]));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("Bala");
    expect(screen.getByText("Asha")).toBeTruthy();
  });

  it("says whether the member looking is on the list, and where to change it", async () => {
    api.apiGet.mockResolvedValue(page([], { you_are_listed: false }));
    render(<MembersPage />);
    expect(await screen.findByText(/you're hidden from this list/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Show me" }).getAttribute("href")).toBe("/profile#privacy");
    expect(screen.getByText("No members to show yet")).toBeTruthy();
  });

  it("does not load again when the token is renewed", async () => {
    api.apiGet.mockResolvedValue(page([member("Asha")]));
    render(<MembersPage />);
    await screen.findByText("Asha");
    act(() => useAuthStore.getState().updateSession(PRIYA, "t2"));
    await waitFor(() => expect(useAuthStore.getState().accessToken).toBe("t2"));
    expect(api.apiGet).toHaveBeenCalledOnce();
  });
});

describe("pages kept in the browser", () => {
  const all = { city: "", skill: "" };

  it("asks once a minute, separately for each account", async () => {
    vi.useFakeTimers();
    api.apiGet.mockResolvedValue(page([]));
    await listMembers("t", "u1", all);
    await listMembers("t", "u1", all);
    expect(api.apiGet).toHaveBeenCalledTimes(1);
    await listMembers("t", "u2", all);
    expect(api.apiGet).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(MEMBERS_KEPT_MS);
    await listMembers("t", "u1", all);
    expect(api.apiGet).toHaveBeenCalledTimes(3);
  });

  it("forgets them after a block or a privacy change, even one that lands mid-load", async () => {
    api.apiGet.mockResolvedValue(page([]));
    await listMembers("t", "u1", all);
    await blockUser("t", "u9");
    await listMembers("t", "u1", all);
    expect(api.apiGet).toHaveBeenCalledTimes(2);
    await updatePrivacy("t", { show_in_members: false });

    let answer: (value: MemberListPage) => void = () => {};
    api.apiGet.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const loading = listMembers("t", "u1", all);
    forgetMembers();
    answer(page([]));
    await loading;
    await listMembers("t", "u1", all);
    expect(api.apiGet).toHaveBeenCalledTimes(4);
  });
});

describe("tags", () => {
  it("offers none that could pass for a check, a team role or a request for help", () => {
    for (const label of Object.values(MEMBER_TAGS)) {
      expect(label).not.toMatch(/admin|verif|moderat|healall|team|staff|official|doctor|lawyer|police|needs? help/i);
    }
  });
});
