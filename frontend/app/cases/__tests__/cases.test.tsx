import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { CaseListResponse, CaseResponse, UserInfo } from "@/lib/types/api";

const api = vi.hoisted(() => ({ listCases: vi.fn() }));
vi.mock("@/lib/api/cases", () => api);

import CasesPage from "@/app/cases/page";

const ME = { id: "me", name: "Priya Sharma", roles: ["help_seeker"] } as UserInfo;

function item(id: string, overrides: Partial<CaseResponse> = {}): CaseResponse {
  return {
    id,
    post: { id: `p-${id}`, title: `Case ${id}`, category: "on_ground", urgency: "critical", city: "Pune", author_id: "x" },
    owner: null,
    status: "active",
    helper_count: 0,
    viewer_is_helper: false,
    closure_requested_by: null,
    closure_requested_at: null,
    closed_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function page(items: CaseResponse[], n = 1, has_next = false, total = 100): CaseListResponse {
  return { items, page: n, per_page: 20, total, has_next };
}

beforeEach(() => {
  vi.resetAllMocks();
  useAuthStore.getState().clearSession();
  useAuthStore.getState().setSession("t", ME);
});

describe("CasesPage", () => {
  it("names every real status in words and says what your part is", async () => {
    api.listCases.mockResolvedValue(
      page([
        item("1", { post: { ...item("1").post, author_id: "me" } }),
        item("2", { status: "closure_requested", viewer_is_helper: true, helper_count: 1 }),
        item("3", { status: "closed", helper_count: 3 }),
        item("4", { status: "reopened" }),
      ]),
    );
    render(<CasesPage />);

    const cards = within(await screen.findByRole("list", { name: /cases/i })).getAllByRole("article");
    expect(cards[0].textContent).toContain("Active");
    expect(cards[0].textContent).toContain("Your request");
    expect(cards[0].textContent).toContain("No helpers yet");
    expect(cards[1].textContent).toContain("Closing");
    expect(cards[1].textContent).toContain("You're helping");
    expect(cards[1].textContent).toContain("1 helper");
    expect(cards[2].textContent).toContain("Closed");
    expect(cards[2].textContent).toContain("3 helpers");
    expect(cards[3].textContent).toContain("Reopened");
    expect(within(cards[0]).getByRole("link").getAttribute("href")).toBe("/cases/1");
  });

  it("keeps the urgency alarm off closed cases", async () => {
    api.listCases.mockResolvedValue(page([item("1"), item("2", { status: "closed" })]));
    render(<CasesPage />);
    expect(await screen.findAllByText("Critical")).toHaveLength(1);
  });

  it("loads the next page", async () => {
    api.listCases
      .mockResolvedValueOnce(page([item("1"), item("2")], 1, true))
      .mockResolvedValueOnce(page([item("3")], 2));
    render(<CasesPage />);

    fireEvent.click(await screen.findByRole("button", { name: /show more/i }));
    await screen.findByText("Case 3");
    expect(screen.getAllByRole("article")).toHaveLength(3);
    expect(api.listCases).toHaveBeenLastCalledWith("t", 2, 20);
    expect(api.listCases).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: /show more/i })).toBeNull();
  });

  it.each([
    // [what happened after page 1 was read, the list as it is now, two to a page]
    ["a case further down got a note and moved to the top", ["4", "1", "2", "3"]],
    ["a case on the first page was removed", ["2", "3", "4"]],
  ])("misses no case and repeats none when %s", async (_what, now) => {
    const read = (ids: string[], n: number) =>
      page(ids.slice(2 * n - 2, 2 * n).map((id) => item(id)), n, ids.length > 2 * n, ids.length);
    api.listCases.mockResolvedValueOnce(read(["1", "2", "3", "4"], 1));
    api.listCases.mockImplementation(async (_token: string, n: number) => read(now, n));
    render(<CasesPage />);
    fireEvent.click(await screen.findByRole("button", { name: /show more/i }));

    await screen.findByText("Case 4");
    const shown = screen.getAllByRole("article").map((card) => within(card).getByRole("link").textContent);
    expect(shown).toEqual(now.map((id) => `Case ${id}`));
    expect(screen.queryByRole("button", { name: /show more/i })).toBeNull();
  });

  it("keeps what's loaded when the next page fails, and retries that page", async () => {
    api.listCases
      .mockResolvedValueOnce(page([item("1")], 1, true))
      .mockRejectedValueOnce(new ApiError("HealAll is temporarily unavailable.", 503))
      .mockResolvedValueOnce(page([item("2")], 2, false));
    render(<CasesPage />);

    fireEvent.click(await screen.findByRole("button", { name: /show more/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("temporarily unavailable");
    expect(screen.getByText("Case 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await screen.findByText("Case 2");
    expect(api.listCases).toHaveBeenLastCalledWith("t", 2, 20);
  });

  it("retries a refresh that failed from the first page", async () => {
    api.listCases
      .mockResolvedValueOnce(page([item("1")], 1, true))
      .mockRejectedValueOnce(new ApiError("HealAll is temporarily unavailable.", 503))
      .mockResolvedValueOnce(page([item("3")]));
    render(<CasesPage />);
    await screen.findByText("Case 1");
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));

    fireEvent.click(await screen.findByRole("button", { name: /try again/i }));
    await screen.findByText("Case 3");
    expect(api.listCases).toHaveBeenLastCalledWith("t", 1, 20);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ignores answers from before a refresh, whether they worked or not", async () => {
    const old: { resolve: (p: unknown) => void; reject: (e: Error) => void }[] = [];
    const slow = () => new Promise((resolve, reject) => { old.push({ resolve, reject }); });
    api.listCases
      .mockResolvedValueOnce(page([item("1")], 1, true))
      .mockImplementationOnce(slow) // page 2
      .mockImplementationOnce(slow) // first refresh
      .mockResolvedValueOnce(page([item("9")])); // second refresh
    render(<CasesPage />);
    fireEvent.click(await screen.findByRole("button", { name: /show more/i }));
    const refresh = screen.getByRole("button", { name: /refresh/i });
    fireEvent.click(refresh);
    fireEvent.click(refresh);
    await screen.findByText("Case 9");

    await act(async () => {
      old[0].reject(new ApiError("HealAll is temporarily unavailable.", 503));
      old[1].resolve(page([item("5")], 1, true));
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Case 5")).toBeNull();
    expect(screen.getByText("Case 9")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /show more|loading/i })).toBeNull();
  });

  it("keeps every page, and the one on its way, when the sign-in renews", async () => {
    let finishThird: (p: unknown) => void = () => {};
    api.listCases
      .mockResolvedValueOnce(page([item("1")], 1, true))
      .mockResolvedValueOnce(page([item("2")], 2, true))
      .mockImplementationOnce(() => new Promise((resolve) => { finishThird = resolve; }))
      .mockResolvedValueOnce(page([item("4")], 4, false));
    render(<CasesPage />);
    fireEvent.click(await screen.findByRole("button", { name: /show more/i }));
    await screen.findByText("Case 2");
    fireEvent.click(screen.getByRole("button", { name: /show more/i }));
    await act(async () => useAuthStore.getState().setSession("t2", ME));
    await act(async () => finishThird(page([item("3")], 3, true)));

    for (const title of ["Case 1", "Case 2", "Case 3"]) expect(screen.getByText(title)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /show more/i }));
    await screen.findByText("Case 4");
    expect(api.listCases).toHaveBeenLastCalledWith("t2", 4, 20);
    expect(api.listCases).toHaveBeenCalledTimes(4);
  });

  it("never shows one account's cases to the next, nor after signing out", async () => {
    let finishOld: (p: unknown) => void = () => {};
    api.listCases
      .mockResolvedValueOnce(page([item("1")]))
      .mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }))
      .mockRejectedValueOnce(new ApiError("HealAll is temporarily unavailable.", 503));
    render(<CasesPage />);
    await screen.findByText("Case 1");
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));

    await act(async () => useAuthStore.getState().clearSession());
    await act(async () => finishOld(page([item("1")])));
    expect(screen.queryByText("Case 1")).toBeNull();

    await act(async () => useAuthStore.getState().setSession("t2", { ...ME, id: "someone-else" }));
    await screen.findByRole("alert");
    expect(screen.queryByText("Case 1")).toBeNull();
  });

  it("tells the coordinator apart from the person who asked", async () => {
    const asked = item("1").post;
    api.listCases.mockResolvedValue(
      page([
        item("1", { owner: { ...ME }, post: { ...asked, author_id: "someone-else" }, helper_count: 1 }),
        item("2", { owner: null, post: { ...asked, author_id: "me" }, helper_count: 3 }),
      ]),
    );
    render(<CasesPage />);
    const cards = await screen.findAllByRole("article");
    expect(cards[0].textContent).not.toContain("Your request");
    expect(within(cards[0]).getByText("1 helper")).toBeTruthy();
    expect(cards[1].textContent).toContain("Your request");
    expect(within(cards[1]).getByText("3 helpers")).toBeTruthy();
  });

  it("refreshes from the first page", async () => {
    api.listCases.mockResolvedValueOnce(page([item("1")])).mockResolvedValueOnce(page([item("9")]));
    render(<CasesPage />);
    await screen.findByText("Case 1");
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));
    await screen.findByText("Case 9");
    expect(screen.queryByText("Case 1")).toBeNull();
    expect(api.listCases).toHaveBeenLastCalledWith("t", 1, 20);
  });

  it("explains where cases come from when there are none", async () => {
    api.listCases.mockResolvedValue(page([]));
    render(<CasesPage />);
    expect(await screen.findByRole("heading", { name: /no cases yet/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /browse open requests/i }).getAttribute("href")).toBe("/feed");
  });
});
