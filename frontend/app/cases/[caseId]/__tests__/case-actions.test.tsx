import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/lib/stores/auth-store";
import type { CaseResponse, UserInfo } from "@/lib/types/api";

const api = vi.hoisted(() => ({
  getCase: vi.fn(),
  listCaseNotes: vi.fn(),
  addCaseNote: vi.fn(),
  offerHelp: vi.fn(),
  closeCase: vi.fn(),
  reopenCase: vi.fn(),
}));
vi.mock("@/lib/api/cases", () => api);
vi.mock("next/navigation", () => ({ useParams: () => ({ caseId: "k1" }) }));

import CaseDetailPage from "@/app/cases/[caseId]/page";

function detail(overrides: Partial<CaseResponse> = {}): CaseResponse {
  return {
    id: "k1",
    post: { id: "p1", title: "Groceries for my neighbour", category: "on_ground", urgency: "high", city: "Pune", author_id: "author" },
    owner: null,
    status: "active",
    helper_count: 1,
    viewer_is_helper: false,
    viewer_has_offered: false,
    closure_requested_by: null,
    closure_requested_at: null,
    closed_at: null,
    created_at: "2026-12-27T09:00:00Z",
    updated_at: "2026-12-27T09:00:00Z",
    ...overrides,
  };
}

const asked = detail({ status: "closure_requested", closure_requested_by: "author", closure_requested_at: "2026-12-27T10:00:00Z" });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });

async function open(id: string, ...roles: string[]) {
  useAuthStore.getState().setSession("t", { id, name: "Me", roles } as UserInfo);
  render(<CaseDetailPage />);
  await screen.findByRole("heading", { name: "Groceries for my neighbour" });
}

function sendClosing(send: string) {
  fireEvent.click(button(/close this case/i));
  fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "All done." } });
  fireEvent.click(button(send));
}

beforeEach(() => {
  vi.resetAllMocks();
  api.getCase.mockResolvedValue(detail());
  api.listCaseNotes.mockResolvedValue([]);
  useAuthStore.getState().clearSession();
});

describe("Changing a case", () => {
  it("says a request to close was sent without waiting to read the case again", async () => {
    await open("author");
    api.closeCase.mockResolvedValue({ confirmed_by: null });
    let answer: (item: CaseResponse) => void = () => {};
    api.getCase.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    sendClosing("Ask to close");
    expect(await screen.findByText("Sent. A verifier will confirm it.")).toBeTruthy();
    // The case on screen still looks open, but they can't ask twice.
    expect(button("Ask to close this case").disabled).toBe(true);
    await act(async () => answer({ ...asked }));
    expect(screen.getByText("You asked to close this case.")).toBeTruthy();
    expect(screen.getByText("Sent. A verifier will confirm it.")).toBeTruthy();
  });

  it.each([
    ["closed", "s", "The case is closed."],
    ["only asked", null, "Sent. A verifier will confirm it."],
  ])("goes by the API's answer, not by the role from the last sign-in: %s", async (_, confirmed_by, says) => {
    await open("author", "admin");
    api.closeCase.mockResolvedValue({ confirmed_by });
    sendClosing("Close case");
    expect(await screen.findByText(says)).toBeTruthy();
  });

  it("tells the API which request to close was on screen, whatever the role", async () => {
    // Just made a verifier: this page doesn't know, but the API won't close past a request they haven't read.
    await open("author");
    api.closeCase.mockResolvedValue({ confirmed_by: null });
    sendClosing("Ask to close");
    await waitFor(() => expect(api.closeCase.mock.calls[0][2]).toHaveProperty("closure_requested_at", null));
  });

  it("keeps a button off until its own change is done, even if a note is saved first", async () => {
    api.getCase.mockResolvedValue(asked);
    await open("s", "admin");
    api.reopenCase.mockImplementation(() => new Promise(() => {}));
    api.addCaseNote.mockResolvedValue({ id: "n1", body: "Called.", author: { name: "Me" }, created_at: "2026-12-27T09:00:00Z" });
    fireEvent.change(screen.getByLabelText("Add a note"), { target: { value: "Called." } });
    fireEvent.click(button("Keep it open"));
    fireEvent.click(button("Add note"));
    await screen.findByText("Note added.");
    expect(button("Keep it open").disabled).toBe(true);
  });

  it("doesn't join when a second tap on \"Keep it open\" lands on what comes up there", async () => {
    api.getCase.mockResolvedValue(asked);
    await open("s", "admin");
    api.reopenCase.mockResolvedValue(detail());
    api.getCase.mockResolvedValue(detail());
    fireEvent.click(button("Keep it open"));
    const join = await screen.findByRole<HTMLButtonElement>("button", { name: /join as a helper/i });
    // The case has been read again by now: nothing else keeps the button off.
    await act(async () => {});
    fireEvent.click(join);
    expect(api.offerHelp).not.toHaveBeenCalled();
    await waitFor(() => expect(join.disabled).toBe(false));
  });

  it("tells staff to wait when the API is a version behind", async () => {
    api.getCase.mockResolvedValue({ ...asked, viewer_is_helper: undefined });
    await open("s", "admin");
    expect(screen.getByText(/you can't answer yet/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /keep it open|close this case/i })).toBeNull();
  });

  it("announces a request to close that comes in while the page is open", async () => {
    api.addCaseNote.mockResolvedValue({ id: "n1", body: "Called.", author: { name: "Me" }, created_at: "2026-12-27T09:00:00Z" });
    await open("s", "admin");
    await screen.findByText(/no notes yet/i);
    // There from the start, or a screen reader stays silent.
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    api.getCase.mockResolvedValue(asked);
    fireEvent.change(screen.getByLabelText("Add a note"), { target: { value: "Called." } });
    fireEvent.click(button("Add note"));
    await waitFor(() => expect(status.textContent).toMatch(/wants to close this case.*we can't show their reason/i));
    expect(status.isConnected).toBe(true);
    // Only the words: a button isn't read out with them.
    expect(status.contains(button("Keep it open"))).toBe(false);
  });

  it("announces another request's reason, when only that changes", async () => {
    api.addCaseNote.mockResolvedValue({ id: "n1", body: "Called.", author: { name: "Me" }, created_at: "2026-12-27T09:00:00Z" });
    const request = (remarks: string, at: string) => ({ ...asked, closure_requested_at: at, closure_request: { remarks, resolution_type: "resolved" } });
    api.getCase.mockResolvedValue(request("Ravi drove us.", "2026-12-27T10:00:00Z"));
    await open("s", "admin");
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Ravi drove us.");
    api.getCase.mockResolvedValue(request("Nobody came.", "2026-12-27T11:00:00Z"));
    fireEvent.change(screen.getByLabelText("Add a note"), { target: { value: "Called." } });
    fireEvent.click(button("Add note"));
    await waitFor(() => expect(status.textContent).toContain("Nobody came."));
    expect(status.isConnected).toBe(true);
  });

  it("sends an outcome that is still on offer when a verifier stops being one", async () => {
    await open("author", "case_verifier");
    fireEvent.click(button(/close this case/i));
    fireEvent.click(screen.getByLabelText(/not a genuine request/i));
    act(() => useAuthStore.getState().setSession("t", { id: "author", name: "Me", roles: [] as string[] } as UserInfo));
    expect(screen.getByLabelText<HTMLInputElement>(/help was given/i).checked).toBe(true);
    api.closeCase.mockResolvedValue({ confirmed_by: null });
    fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "All done." } });
    fireEvent.click(button("Ask to close"));
    await waitFor(() => expect(api.closeCase.mock.calls[0]?.[2]).toMatchObject({ resolution_type: "resolved" }));
  });

  it.each([
    ["only a verifier's own", ["case_verifier"], 1],
    ["not the author's", [], 0],
  ])("offers \"Not a genuine request\" to who decides: %s", async (_, roles, shown) => {
    await open("author", ...roles);
    fireEvent.click(button(/close this case/i));
    expect(screen.queryAllByLabelText(/not a genuine request/i)).toHaveLength(shown);
  });

  it("drops a draft when a request came and was turned down in the meantime", async () => {
    api.addCaseNote.mockResolvedValue({ id: "n1", body: "Called.", author: { name: "Me" }, created_at: "2026-12-27T09:00:00Z" });
    await open("s", "admin");
    fireEvent.click(button(/close this case/i));
    fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "All done." } });
    api.getCase.mockResolvedValue(detail({ status: "reopened" }));
    fireEvent.change(screen.getByLabelText("Add a note"), { target: { value: "Called." } });
    fireEvent.click(button("Add note"));
    await waitFor(() => expect(screen.queryByLabelText("What happened?")).toBeNull());
    expect(screen.getByText("All done.")).toBeTruthy();
  });

  it("tells someone who isn't staff any more why they can see the case", async () => {
    await open("v");
    expect(screen.getByText("You can see this case because you checked the request.")).toBeTruthy();
  });
});
