import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { CaseResponse, UserInfo } from "@/lib/types/api";

const api = vi.hoisted(() => ({
  getCase: vi.fn(),
  listCaseNotes: vi.fn(),
  addCaseNote: vi.fn(),
  closeCase: vi.fn(),
  withdrawHelp: vi.fn(),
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
    closure_requested_by: null,
    closure_requested_at: null,
    closed_at: null,
    created_at: "2026-12-27T09:00:00Z",
    updated_at: "2026-12-27T09:00:00Z",
    ...overrides,
  };
}

const asked = (at: string) =>
  detail({ status: "closure_requested", closure_requested_by: "author", closure_requested_at: `2026-12-27T${at}:00Z` });

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const box = (label: string) => screen.queryByLabelText<HTMLTextAreaElement>(label);

/** Opens the case as this person, with the form to close it open and filled in. */
async function writeClosing(words: string, ...roles: string[]) {
  useAuthStore.getState().setSession("t", { id: roles.length ? "s" : "author", name: "Me", roles } as UserInfo);
  render(<CaseDetailPage />);
  await screen.findByRole("heading", { name: "Groceries for my neighbour" });
  click(/close this case/i);
  type("What happened?", words);
}

/** The case changes, and the page reads it again after a note. */
async function change(now: CaseResponse) {
  api.getCase.mockResolvedValue(now);
  type("Add a note", "Called them.");
  click("Add note");
  await waitFor(() => expect(box("What happened?")).toBeNull());
}

beforeEach(() => {
  vi.resetAllMocks();
  api.getCase.mockResolvedValue(detail());
  api.listCaseNotes.mockResolvedValue([]);
  api.addCaseNote.mockResolvedValue({ id: "n1", body: "Called them.", author: { name: "Me" }, created_at: "2026-12-27T09:00:00Z" });
  api.closeCase.mockResolvedValue({});
  useAuthStore.getState().clearSession();
});

describe("Words someone didn't get to send", () => {
  it("are all kept when the case changes twice, each until it's discarded", async () => {
    await writeClosing("First words.", "admin");
    await change(asked("10:00"));
    click(/close this case/i);
    type("What happened?", "Second words.");
    await change(asked("11:00"));
    expect(screen.getByText("First words.")).toBeTruthy();
    expect(screen.getByText("Second words.")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Discard" })[0]);
    expect(screen.queryByText("First words.")).toBeNull();
    expect(screen.getByText("Second words.")).toBeTruthy();
    // Not on the next "Discard", which is for other words.
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Notes" }));
  });

  it("are kept even when someone else asks to close in the same words", async () => {
    await writeClosing("All done.", "admin");
    await change({ ...asked("10:00"), closure_request: { remarks: "All done.", resolution_type: "resolved" } });
    api.reopenCase.mockResolvedValue(detail({ status: "reopened" }));
    api.getCase.mockResolvedValue(detail({ status: "reopened" }));
    click("Keep it open");
    await screen.findByText("The case stays open.");
    expect(screen.getByText("All done.")).toBeTruthy();
  });

  it("stay when something else is sent, and go when they are sent", async () => {
    await writeClosing("First words.", "admin");
    await change(asked("10:00"));
    click(/close this case/i);
    type("What happened?", "Second words.");
    await change(asked("11:00"));
    click(/close this case/i);
    type("What happened?", " Second words. ");
    api.getCase.mockResolvedValue(detail({ status: "closed" }));
    click("Close case");
    await screen.findByText("This case is closed.");
    expect(screen.getByText("First words.")).toBeTruthy();
    expect(screen.queryByText("Second words.")).toBeNull();
  });

  it("can't be added to while the rest is on its way", async () => {
    let refuse: (err: Error) => void = () => {};
    api.closeCase.mockImplementation(() => new Promise((_, reject) => { refuse = reject; }));
    await writeClosing("All done.");
    click("Ask to close");
    expect(box("What happened?")?.readOnly).toBe(true);
    expect(screen.getByRole("radio", { name: /help was given/i }).matches(":disabled")).toBe(true);
    await act(async () => refuse(new TypeError("Failed to fetch")));
    expect(box("What happened?")?.readOnly).toBe(false);
    expect(box("What happened?")?.value).toBe("All done.");
    expect(screen.getByRole("radio", { name: /help was given/i }).matches(":disabled")).toBe(false);
  });

  it.each([
    ["closing", "Ask to close"],
    ["note", "Add note"],
  ])("can be sent again from the same button when a %s fails", async (_, name) => {
    let refuse: (err: Error) => void = () => {};
    const never = () => new Promise((_resolve, reject) => { refuse = reject; });
    api.closeCase.mockImplementation(never);
    api.addCaseNote.mockImplementation(never);
    await writeClosing("All done.");
    type("Add a note", "Rice came on Tuesday.");
    const send = screen.getByRole("button", { name });
    send.focus();
    fireEvent.click(send);
    // Browsers take the focus off a button that's turned off. jsdom leaves it there, so move it by hand.
    const elsewhere = screen.getByRole("link", { name: /read the full request/i });
    elsewhere.focus();
    elsewhere.blur();
    expect(document.activeElement).toBe(document.body);
    await act(async () => refuse(new TypeError("Failed to fetch")));
    expect(document.activeElement).toBe(send);
  });

  it("are kept when staff leave the case open after all", async () => {
    api.getCase.mockResolvedValue(asked("10:00"));
    await writeClosing("Asha says it's done.", "case_verifier");
    api.reopenCase.mockResolvedValue(detail());
    api.getCase.mockResolvedValue(detail());
    click("Keep it open");
    await screen.findByText("The case stays open.");
    expect(box("What happened?")).toBeNull();
    expect(screen.getByText("Asha says it's done.")).toBeTruthy();
  });

  it("are kept when the form goes because they may no longer close the case", async () => {
    api.getCase.mockResolvedValue(detail({ owner: { id: "author", name: "Me" } as CaseResponse["owner"], post: { ...detail().post, author_id: "asha" } }));
    await writeClosing("Asha says it's done.");
    await change(detail({ post: { ...detail().post, author_id: "asha" } }));
    expect(screen.getByText("Asha says it's done.")).toBeTruthy();
  });

  it("are kept when they lose the case itself", async () => {
    await writeClosing("All done.");
    type("Add a note", "Rice came on Tuesday.");
    const gone = new ApiError("Case not found", 404);
    api.closeCase.mockRejectedValue(gone);
    api.getCase.mockRejectedValue(gone);
    click("Ask to close");
    await screen.findByRole("heading", { name: /you can't open this case/i });
    expect(screen.getByText("All done.")).toBeTruthy();
    expect(screen.getByText("Rice came on Tuesday.")).toBeTruthy();
  });

  it("are kept when they stop helping with a note half-written", async () => {
    useAuthStore.getState().setSession("t", { id: "h", name: "Me", roles: ["helper"] } as unknown as UserInfo);
    api.getCase.mockResolvedValue(detail({ viewer_is_helper: true }));
    api.withdrawHelp.mockResolvedValue({});
    render(<CaseDetailPage />);
    await screen.findByRole("heading", { name: "Groceries for my neighbour" });
    type("Add a note", "Rice came on Tuesday.");
    api.getCase.mockRejectedValue(new ApiError("You don't have access to this case", 403));
    click("Stop helping");
    click(/yes|stop/i);
    await screen.findByRole("heading", { name: /you've stopped helping/i });
    expect(screen.getByText("Rice came on Tuesday.")).toBeTruthy();
    // It's them who left: the case is as it was.
    expect(screen.queryByText(/the case has changed/i)).toBeNull();
  });
});
