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

function page(items: CaseResponse[], has_next = false): CaseListResponse {
  return { items, page: 1, per_page: 20, total: 100, has_next };
}

/** The API holding these cases, latest activity first. Change `ids` to change the list. */
function serve(list: { ids: number[] }) {
  api.listCases.mockImplementation(async (_token: string, n: number, per: number) =>
    page(list.ids.slice((n - 1) * per, n * per).map((id) => item(String(id))), n * per < list.ids.length));
}

const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const shown = () => screen.getAllByRole("article").map((card) => Number(within(card).getByRole("link").textContent?.replace("Case ", "")));
const showMore = () => fireEvent.click(screen.getByRole("button", { name: /show more/i }));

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
    expect(cards[3].textContent).toContain("Active");
    expect(within(cards[0]).getByRole("link").getAttribute("href")).toBe("/cases/1");
  });

  it("keeps the urgency alarm off closed cases", async () => {
    api.listCases.mockResolvedValue(page([item("1"), item("2", { status: "closed" })]));
    render(<CasesPage />);
    expect(await screen.findAllByText("Critical")).toHaveLength(1);
  });

  it("shows 20 more at a time, until there are no more", async () => {
    serve({ ids: upTo(45) });
    render(<CasesPage />);
    await screen.findByText("Case 20");
    showMore();
    await screen.findByText("Case 40");
    showMore();
    await screen.findByText("Case 45");
    expect(shown()).toEqual(upTo(45));
    expect(screen.getByRole("status").textContent).toBe("Showing 45 cases");
    expect(api.listCases.mock.calls.map((c) => c.slice(1))).toEqual([[1, 20], [1, 40], [1, 60]]);
    expect(screen.queryByRole("button", { name: /show more/i })).toBeNull();
  });

  it.each([
    ["a case further down got a note and moved to the top", 21, [21, ...upTo(20)]],
    ["a case on the first page was removed", 21, upTo(21).slice(1)],
    ["the viewer left one case and joined another, so there are as many as before", 25, [99, ...upTo(25).filter((id) => id !== 5)]],
  ])("misses no case and repeats none when %s", async (_what, before, now) => {
    const list = { ids: upTo(before) };
    serve(list);
    render(<CasesPage />);
    await screen.findByText("Case 20");
    list.ids = now;
    showMore();
    await screen.findByText(`Case ${before}`);
    expect(shown()).toEqual(now);
    expect(screen.queryByRole("button", { name: /show more/i })).toBeNull();
  });

  it("keeps the focus on the button, and asks only once, while more are on their way", async () => {
    let finish: (p: unknown) => void = () => {};
    api.listCases
      .mockResolvedValueOnce(page([item("1")], true))
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    render(<CasesPage />);
    await screen.findByText("Case 1");
    const more = screen.getByRole("button", { name: /show more/i }) as HTMLButtonElement;
    more.focus();
    fireEvent.click(more);
    // A disabled button would lose the focus in a browser.
    expect(more.disabled).toBe(false);
    expect(more.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(more);
    expect(api.listCases).toHaveBeenCalledTimes(2);
    await act(async () => finish(page([item("1"), item("2")], true)));
    expect(document.activeElement).toBe(more);
    expect(more.textContent).toBe("Show more cases");
  });

  it("says so when there are more than the API gives at once", async () => {
    // Only the last one of each answer, as drawing thousands of cards takes long.
    api.listCases.mockImplementation(async (_token: string, _n: number, per: number) => page([item(String(per))], true));
    render(<CasesPage />);
    for (let n = 20; n < 500; n += 20) {
      await screen.findByText(`Case ${n}`);
      showMore();
    }
    expect(await screen.findByText(/these are the 500 cases with the latest activity/i)).toBeTruthy();
    expect(api.listCases).toHaveBeenLastCalledWith("t", 1, 500);
    expect(screen.queryByRole("button", { name: /show more/i })).toBeNull();
  });

  it("keeps what's loaded when showing more fails, and tries that again", async () => {
    api.listCases
      .mockResolvedValueOnce(page([item("1")], true))
      .mockRejectedValueOnce(new ApiError("HealAll is temporarily unavailable.", 503))
      .mockResolvedValueOnce(page([item("1"), item("2")]));
    render(<CasesPage />);

    fireEvent.click(await screen.findByRole("button", { name: /show more/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("temporarily unavailable");
    expect(screen.getByText("Case 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await screen.findByText("Case 2");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(api.listCases).toHaveBeenLastCalledWith("t", 1, 40);
  });

  it("retries a refresh that failed from the first page", async () => {
    api.listCases
      .mockResolvedValueOnce(page([item("1")], true))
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
      .mockResolvedValueOnce(page([item("1")], true))
      .mockImplementationOnce(slow) // show more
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
      old[1].resolve(page([item("5")], true));
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Case 5")).toBeNull();
    expect(screen.getByText("Case 9")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /show more|loading/i })).toBeNull();
  });

  it("keeps the list, and the longer one on its way, when the sign-in renews", async () => {
    let finish: (p: unknown) => void = () => {};
    api.listCases
      .mockResolvedValueOnce(page([item("1")], true))
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(page([item("1"), item("2"), item("3")]));
    render(<CasesPage />);
    await screen.findByText("Case 1");
    showMore();
    await act(async () => useAuthStore.getState().setSession("t2", ME));
    expect(screen.getByText("Case 1")).toBeTruthy();
    await act(async () => finish(page([item("1"), item("2")], true)));

    expect(shown()).toEqual([1, 2]);
    showMore();
    await screen.findByText("Case 3");
    expect(api.listCases).toHaveBeenLastCalledWith("t2", 1, 60);
    expect(api.listCases).toHaveBeenCalledTimes(3);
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

  it("tells the author on the card that someone is waiting for an answer", async () => {
    api.listCases.mockResolvedValue(page([item("1", { waiting_count: 1 }), item("2", { waiting_count: 3 }), item("3", { waiting_count: 0 })]));
    render(<CasesPage />);
    expect(await screen.findByText("1 person wants to help")).toBeTruthy();
    expect(screen.getByText("3 people want to help")).toBeTruthy();
    expect(screen.getAllByText(/wants? to help/)).toHaveLength(2);
  });
});
