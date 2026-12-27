import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { CaseNoteResponse, CaseResponse, UserInfo } from "@/lib/types/api";

const api = vi.hoisted(() => ({
  getCase: vi.fn(),
  listCaseNotes: vi.fn(),
  addCaseNote: vi.fn(),
  closeCase: vi.fn(),
  offerHelp: vi.fn(),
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
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function note(id: string, body: string): CaseNoteResponse {
  return {
    id,
    case_id: "k1",
    author: { id: "h", name: "Rahul Verma", verification_level: 1 },
    body,
    support_type: null,
    hours_contributed: null,
    attachment_s3_key: null,
    created_at: new Date().toISOString(),
  };
}

function signIn(id: string, ...roles: string[]) {
  useAuthStore.getState().setSession("t", { id, name: "Me", roles: ["helper", ...roles] } as UserInfo);
}

const button = (name: RegExp) => screen.queryByRole("button", { name });
const loaded = () => screen.findByRole("heading", { name: "Groceries for my neighbour" });

beforeEach(() => {
  vi.resetAllMocks();
  api.getCase.mockResolvedValue(detail());
  api.listCaseNotes.mockResolvedValue([]);
  useAuthStore.getState().clearSession();
});

describe("CaseDetailPage", () => {
  it("lets a helper stop helping, after a second look, and nothing the API would refuse", async () => {
    signIn("h");
    api.getCase.mockResolvedValue(detail({ viewer_is_helper: true }));
    api.withdrawHelp.mockResolvedValue({});
    render(<CaseDetailPage />);
    await loaded();
    expect(button(/join as a helper/i)).toBeNull();
    expect(button(/close/i)).toBeNull();
    expect(button(/reopen/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Stop helping" }));
    // Focus moves to the safe answer, and back when they change their mind.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep helping" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep helping" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Stop helping" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop helping" }));
    expect(api.withdrawHelp).not.toHaveBeenCalled();
    api.getCase.mockRejectedValue(new ApiError("You don't have access to this case", 403));
    fireEvent.click(within(screen.getByRole("group", { name: /stop helping/i })).getByRole("button", { name: "Stop helping" }));

    const done = await screen.findByRole("heading", { name: /you've stopped helping/i });
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.contains(done)).toBe(true);
    expect(api.withdrawHelp).toHaveBeenCalledWith("t", "k1", "h");
  });

  it("keeps the case open for someone who may still see it after they stop helping", async () => {
    signIn("s", "admin");
    api.getCase.mockResolvedValue(detail({ viewer_is_helper: true }));
    api.withdrawHelp.mockResolvedValue({});
    render(<CaseDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Stop helping" }));
    api.getCase.mockResolvedValue(detail({ viewer_is_helper: false, helper_count: 0 }));
    fireEvent.click(within(screen.getByRole("group", { name: /stop helping/i })).getByRole("button", { name: "Stop helping" }));

    expect(await screen.findByRole("button", { name: /join as a helper/i })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /you've stopped helping/i })).toBeNull();
    expect(screen.getByRole("heading", { name: "Groceries for my neighbour" })).toBeTruthy();

    // Back on it: nobody asked to leave again.
    api.offerHelp.mockResolvedValue({});
    api.getCase.mockResolvedValue(detail({ viewer_is_helper: true }));
    fireEvent.click(screen.getByRole("button", { name: /join as a helper/i }));
    expect(await screen.findByRole("button", { name: "Stop helping" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: /stop helping/i })).toBeNull();
  });

  it("lets the author ask to close, with an outcome and a reason the API accepts", async () => {
    signIn("author");
    api.closeCase.mockResolvedValue({});
    render(<CaseDetailPage />);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Ask to close this case" }));

    expect(screen.queryByLabelText(/not a genuine request/i)).toBeNull();
    fireEvent.click(screen.getByLabelText(/no longer needed/i));
    const submit = screen.getByRole("button", { name: "Ask to close" }) as HTMLButtonElement;
    const remarks = screen.getByLabelText("What happened?");
    fireEvent.change(remarks, { target: { value: "  ok  " } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(remarks, { target: { value: "My cousin helped me." } });

    api.getCase.mockResolvedValue(detail({ status: "closure_requested", closure_requested_by: "author" }));
    fireEvent.click(submit);
    expect(await screen.findByText("You asked to close this case.")).toBeTruthy();
    expect(api.closeCase).toHaveBeenCalledWith("t", "k1", {
      closure_remarks: "My cousin helped me.",
      resolution_type: "withdrawn",
      impact_consent: false,
    });
    expect(button(/ask to close/i)).toBeNull();
  });

  it("keeps the closing form and its text when sending fails", async () => {
    signIn("author");
    api.closeCase.mockRejectedValue(new ApiError("HealAll is temporarily unavailable.", 503));
    render(<CaseDetailPage />);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Ask to close this case" }));
    fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "All sorted now." } });
    fireEvent.click(screen.getByRole("button", { name: "Ask to close" }));
    expect((await screen.findByRole("alert")).textContent).toContain("temporarily unavailable");
    expect((screen.getByLabelText("What happened?") as HTMLTextAreaElement).value).toBe("All sorted now.");
    await waitFor(() => expect((screen.getByRole("button", { name: "Ask to close" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("lets staff turn down a request to close", async () => {
    signIn("s", "case_verifier");
    api.getCase.mockResolvedValue(
      detail({
        status: "closure_requested",
        closure_requested_by: "author",
        closure_requested_at: "2026-12-27T10:00:00.123456Z",
        closure_request: { remarks: "My cousin helped me.", resolution_type: "withdrawn" },
      }),
    );
    api.reopenCase.mockResolvedValue(detail({ status: "reopened" }));
    render(<CaseDetailPage />);
    expect(await screen.findByText(/the person who asked for help wants to close this case/i)).toBeTruthy();
    // The form promises a verifier reads this.
    expect(screen.getByText("My cousin helped me.")).toBeTruthy();
    expect(screen.getByText("No longer needed")).toBeTruthy();
    api.getCase.mockResolvedValue(detail({ status: "reopened" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep it open" }));
    expect(await screen.findByText("Reopened")).toBeTruthy();
    expect(screen.getByText("The case stays open.")).toBeTruthy();
    expect(api.reopenCase).toHaveBeenCalledWith("t", "k1", "2026-12-27T10:00:00.123456Z");
  });

  it("confirms the request to close it showed, and shows the case as it is when that one is gone", async () => {
    signIn("s", "admin");
    api.getCase.mockResolvedValue(
      detail({
        status: "closure_requested",
        closure_requested_by: "author",
        closure_requested_at: "2026-12-27T10:00:00.123456Z",
        closure_request: { remarks: "All done.", resolution_type: "resolved" },
      }),
    );
    api.closeCase.mockRejectedValue(new ApiError("This request to close was already answered or replaced.", 409));
    render(<CaseDetailPage />);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: /close this case/i }));
    fireEvent.change(screen.getByRole("textbox", { name: /happened|why|reason|remarks/i }), { target: { value: "Confirmed by phone." } });
    api.getCase.mockResolvedValue(detail({ status: "reopened" }));
    fireEvent.click(screen.getByRole("button", { name: /^close/i }));

    expect(await screen.findByText(/already answered or replaced/i)).toBeTruthy();
    expect(await screen.findByText("Reopened")).toBeTruthy();
    expect(api.closeCase.mock.calls[0][2]).toMatchObject({ closure_requested_at: "2026-12-27T10:00:00.123456Z" });
  });

  it("tells the API when staff close a case without having seen a request to close it", async () => {
    signIn("s", "admin");
    api.closeCase.mockResolvedValue({});
    render(<CaseDetailPage />);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: /close this case/i }));
    fireEvent.change(screen.getByRole("textbox", { name: /happened|why|reason|remarks/i }), { target: { value: "Confirmed by phone." } });
    fireEvent.click(screen.getByRole("button", { name: /^close/i }));
    await waitFor(() => expect(api.closeCase.mock.calls[0][2]).toHaveProperty("closure_requested_at", null));
  });

  it("lets staff join, and shows a closed case as finished", async () => {
    signIn("s", "admin");
    api.offerHelp.mockResolvedValue({});
    render(<CaseDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name: /join as a helper/i }));
    await waitFor(() => expect(api.offerHelp).toHaveBeenCalledWith("t", "k1"));
    await waitFor(() => expect(api.getCase).toHaveBeenCalledTimes(2));
  });

  it("puts a new note at the top, where the API lists it", async () => {
    signIn("author");
    api.listCaseNotes
      .mockResolvedValueOnce([note("n1", "Dropped off rice.")])
      .mockResolvedValue([note("n2", "Milk tomorrow."), note("n1", "Dropped off rice.")]);
    api.addCaseNote.mockResolvedValue(note("n2", "Milk tomorrow."));
    render(<CaseDetailPage />);
    await loaded();
    const add = screen.getByRole("button", { name: "Add note" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Add a note"), { target: { value: " Milk tomorrow. " } });
    fireEvent.click(add);
    await screen.findByText("Milk tomorrow.");
    const rows = within(screen.getByRole("list", { name: /notes/i })).getAllByRole("listitem");
    expect(rows[0].textContent).toContain("Milk tomorrow.");
    expect(rows[1].textContent).toContain("Dropped off rice.");
    expect(api.addCaseNote).toHaveBeenCalledWith("t", "k1", { body: "Milk tomorrow." });
  });

  it("still shows the case when only its notes fail to load", async () => {
    signIn("author");
    api.listCaseNotes.mockRejectedValueOnce(new ApiError("nope", 500)).mockResolvedValueOnce([note("n1", "Dropped off rice.")]);
    render(<CaseDetailPage />);
    await loaded();
    expect(screen.queryByText(/no notes yet/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("Dropped off rice.")).toBeTruthy();
  });

  it("keeps a new note when an older, slower load finishes after it", async () => {
    signIn("author");
    let finishOld: (notes: CaseNoteResponse[]) => void = () => {};
    api.listCaseNotes
      .mockRejectedValueOnce(new ApiError("nope", 500))
      .mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }))
      .mockResolvedValue([note("n2", "Milk tomorrow.")]);
    api.addCaseNote.mockResolvedValue(note("n2", "Milk tomorrow."));
    render(<CaseDetailPage />);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    fireEvent.change(screen.getByLabelText("Add a note"), { target: { value: "Milk tomorrow." } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await screen.findByText("Milk tomorrow.");

    await act(async () => finishOld([]));
    expect(screen.getByText("Milk tomorrow.")).toBeTruthy();
  });

  it("frees the note form once the note is saved, and never lists it twice", async () => {
    signIn("author");
    let finishAdd: (saved: CaseNoteResponse) => void = () => {};
    api.addCaseNote.mockImplementationOnce(() => new Promise((resolve) => { finishAdd = resolve; }));
    api.listCaseNotes
      .mockRejectedValueOnce(new ApiError("nope", 500))
      .mockResolvedValueOnce([note("n2", "Milk tomorrow.")])
      .mockImplementation(() => new Promise(() => {}));
    render(<CaseDetailPage />);
    await loaded();
    const field = screen.getByLabelText("Add a note") as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: "Milk tomorrow." } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    // Loaded again while the note is on its way, so the list has it before the answer does.
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await screen.findByRole("list", { name: /notes/i });

    await act(async () => finishAdd(note("n2", "Milk tomorrow.")));
    expect(await screen.findByText("Note added.")).toBeTruthy();
    expect(field.value).toBe("");
    expect(within(screen.getByRole("list", { name: /notes/i })).getAllByRole("listitem")).toHaveLength(1);
  });

  it("keeps what you go on typing while a note is saved", async () => {
    signIn("author");
    let saved: (n: CaseNoteResponse) => void = () => {};
    api.addCaseNote.mockImplementation(() => new Promise((resolve) => { saved = resolve; }));
    render(<CaseDetailPage />);
    await loaded();
    const field = screen.getByLabelText("Add a note") as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: "Rice came." } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    fireEvent.change(field, { target: { value: "Rice came. Milk tomorrow." } });
    await act(async () => saved(note("n1", "Rice came.")));
    expect(field.value).toBe("Rice came. Milk tomorrow.");
  });

  it("tells someone who isn't on the case so, without a pointless retry", async () => {
    signIn("stranger");
    api.getCase.mockRejectedValue(new ApiError("You don't have access to this case", 403));
    api.listCaseNotes.mockRejectedValue(new ApiError("no", 403));
    render(<CaseDetailPage />);
    expect(await screen.findByRole("heading", { name: /you can't open this case/i })).toBeTruthy();
    expect(button(/try again/i)).toBeNull();
    expect(screen.getByRole("link", { name: /see your cases/i }).getAttribute("href")).toBe("/cases");
  });

  it("offers to try again when the case fails to load", async () => {
    signIn("author");
    api.getCase.mockRejectedValueOnce(new ApiError("HealAll is temporarily unavailable.", 503));
    render(<CaseDetailPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("temporarily unavailable");
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await loaded();
  });
});
