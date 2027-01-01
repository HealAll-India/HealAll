import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { CaseHelperDetail, CaseResponse, UserInfo } from "@/lib/types/api";

const api = vi.hoisted(() => ({
  getCase: vi.fn(),
  listCaseNotes: vi.fn(),
  addCaseNote: vi.fn(),
  offerHelp: vi.fn(),
  listCaseHelpers: vi.fn(),
  acceptHelper: vi.fn(),
  declineHelper: vi.fn(),
  withdrawHelp: vi.fn(),
  updateCaseOwner: vi.fn(),
}));
const requestConsent = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/cases", () => api);
vi.mock("@/lib/api/messages", () => ({ requestConsent }));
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

const person = (id: string, name: string, status: CaseHelperDetail["status"]): CaseHelperDetail => ({
  member: { id, name, verification_level: 1 },
  status,
  offered_at: "2026-12-27T09:00:00Z",
});

function signIn(id: string, ...roles: string[]) {
  useAuthStore.getState().setSession("t", { id, name: "Me", roles: ["helper", ...roles] } as UserInfo);
}

const button = (name: RegExp) => screen.queryByRole("button", { name });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const loaded = () => screen.findByRole("heading", { name: "Groceries for my neighbour" });

beforeEach(() => {
  vi.resetAllMocks();
  api.getCase.mockResolvedValue(detail());
  api.listCaseNotes.mockResolvedValue([]);
  useAuthStore.getState().clearSession();
});

describe("While ID checks are on", () => {
  it("shows the author who is verified, and what accepting shares with someone who isn't", async () => {
    signIn("author");
    api.getCase.mockResolvedValue(detail({ helper_count: 1, waiting_count: 2 }));
    const checked = (row: CaseHelperDetail, id_verified: boolean, sees_address: boolean): CaseHelperDetail => ({
      ...row, sees_address, member: { ...row.member, id_verified, verification_level: id_verified ? 2 : 1 },
    });
    api.listCaseHelpers.mockResolvedValue([
      checked(person("r", "Ravi Kumar", "pending"), false, false),
      checked(person("m", "Meera Shah", "pending"), true, false),
      checked(person("k", "Kabir Das", "active"), false, false),
    ]);
    render(<CaseDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept Ravi Kumar" }));
    expect(screen.getByText(/your exact address only once their ID is verified/)).toBeTruthy();
    click("Not now");
    click("Accept Meera Shah");
    expect(screen.getByText("They will see your exact address and this case's notes.")).toBeTruthy();
    expect(screen.getByText(/can't see your exact address/i)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "ID not checked" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "ID verified" })).toHaveLength(1);
  });

  it("tells a helper on the case why the address is missing", async () => {
    signIn("h");
    api.getCase.mockResolvedValue(detail({ viewer_is_helper: true, viewer_needs_id: true }));
    render(<CaseDetailPage />);
    expect((await screen.findByRole("link", { name: /verify your id/i })).getAttribute("href")).toBe("/verify-id");
  });
});

describe("Joining a case", () => {
  it("has staff ask to join like anyone else, wait, and take it back", async () => {
    signIn("s", "admin");
    api.offerHelp.mockResolvedValue({});
    api.withdrawHelp.mockResolvedValue({});
    render(<CaseDetailPage />);
    const ask = await screen.findByRole("button", { name: /ask to join/i });
    api.getCase.mockResolvedValue(detail({ viewer_has_offered: true }));
    fireEvent.click(ask);
    const takeBack = await screen.findByRole("button", { name: /take back your request/i });
    expect(api.offerHelp).toHaveBeenCalledWith("t", "k1");
    expect(button(/ask to join/i)).toBeNull();
    expect(button(/stop helping/i)).toBeNull();
    // Only the author may see who else is asking.
    expect(api.listCaseHelpers).not.toHaveBeenCalled();

    await waitFor(() => expect((takeBack as HTMLButtonElement).disabled).toBe(false));
    api.getCase.mockResolvedValue(detail());
    fireEvent.click(takeBack);
    expect(api.withdrawHelp).not.toHaveBeenCalled();
    click("Take it back");
    await screen.findByRole("button", { name: /ask to join/i });
    expect(api.withdrawHelp).toHaveBeenCalledWith("t", "k1", "s");
  });

  it("lets the author accept one person and decline another, saying what accepting shares", async () => {
    signIn("author");
    api.getCase.mockResolvedValue(detail({ helper_count: 0, waiting_count: 2 }));
    api.listCaseHelpers.mockResolvedValue([person("r", "Ravi Kumar", "pending"), person("m", "Meera Shah", "pending")]);
    api.acceptHelper.mockResolvedValue({});
    api.declineHelper.mockResolvedValue({});
    render(<CaseDetailPage />);
    const accept = await screen.findByRole("button", { name: "Accept Ravi Kumar" });
    expect(screen.getByText(/anyone you accept sees your exact address/i)).toBeTruthy();

    api.getCase.mockResolvedValue(detail({ helper_count: 1, waiting_count: 1 }));
    api.listCaseHelpers.mockResolvedValue([person("r", "Ravi Kumar", "active"), person("m", "Meera Shah", "pending")]);
    fireEvent.click(accept);
    expect(api.acceptHelper).not.toHaveBeenCalled();
    const sure = screen.getByRole("group", { name: "Let Ravi Kumar join this case?" });
    expect(sure.textContent).toContain("exact address");
    click("Yes, accept");
    expect(await screen.findByText("Can see your exact address")).toBeTruthy();
    expect(api.acceptHelper).toHaveBeenCalledWith("t", "k1", "r");
    expect(api.acceptHelper).toHaveBeenCalledTimes(1);

    const decline = screen.getByRole("button", { name: "Decline Meera Shah" }) as HTMLButtonElement;
    await waitFor(() => expect(decline.disabled).toBe(false));
    api.getCase.mockResolvedValue(detail({ helper_count: 1, waiting_count: 0 }));
    api.listCaseHelpers.mockResolvedValue([person("r", "Ravi Kumar", "active")]);
    fireEvent.click(decline);
    expect(api.declineHelper).not.toHaveBeenCalled();
    click("Yes, decline");
    await waitFor(() => expect(screen.queryByText("Meera Shah")).toBeNull());
    expect(api.declineHelper).toHaveBeenCalledWith("t", "k1", "m");
  });

  it("only asks when a second tap lands on the next person's button", async () => {
    signIn("author");
    api.getCase.mockResolvedValue(detail({ helper_count: 0, waiting_count: 2 }));
    api.listCaseHelpers.mockResolvedValue([person("r", "Ravi Kumar", "pending"), person("m", "Meera Shah", "pending")]);
    api.declineHelper.mockResolvedValue({});
    render(<CaseDetailPage />);
    await screen.findByRole("button", { name: "Decline Ravi Kumar" });
    click("Decline Ravi Kumar");
    api.listCaseHelpers.mockResolvedValue([person("m", "Meera Shah", "pending")]);
    click("Yes, decline");
    // Their row is gone, and the next one is where it was.
    await waitFor(() => expect(screen.queryByText("Ravi Kumar")).toBeNull());
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Decline Meera Shah" }).disabled).toBe(false));
    expect(screen.queryByRole("group")).toBeNull();
    click("Decline Meera Shah");
    expect(api.declineHelper).toHaveBeenCalledTimes(1);
  });

  it("keeps the buttons off until the newest list is in, however late", async () => {
    signIn("author");
    const people = [person("r", "Ravi Kumar", "pending"), person("m", "Meera Shah", "pending")];
    api.getCase.mockResolvedValue(detail({ helper_count: 0, waiting_count: 2 }));
    api.listCaseHelpers.mockResolvedValue(people);
    api.declineHelper.mockResolvedValue({});
    render(<CaseDetailPage />);
    await screen.findByRole("button", { name: "Decline Ravi Kumar" });
    let finishCase: (item: CaseResponse) => void = () => {};
    let finishList: (list: CaseHelperDetail[]) => void = () => {};
    api.getCase.mockImplementationOnce(() => new Promise((resolve) => { finishCase = resolve; }));
    api.listCaseHelpers.mockImplementation(() => new Promise((resolve) => { finishList = resolve; }));
    click("Decline Ravi Kumar");
    click("Yes, decline");
    await screen.findByText("You said no to Ravi Kumar.");
    // Signing in again behind the scenes reads the case once more, and that one is the newest.
    act(() => useAuthStore.setState({ accessToken: "t2" }));
    await waitFor(() => expect(api.listCaseHelpers).toHaveBeenCalledTimes(2));
    await act(async () => finishCase(detail({ helper_count: 0, waiting_count: 1 })));
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    const decline = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name: `Decline ${name}` });
    expect(decline("Meera Shah").disabled).toBe(true);
    await act(async () => finishList([people[1]]));
    expect(screen.queryByText("Ravi Kumar")).toBeNull();
    expect(decline("Meera Shah").disabled).toBe(true);
    await waitFor(() => expect(decline("Meera Shah").disabled).toBe(false));
  });

  it("goes back to the button when an answer couldn't be sent", async () => {
    signIn("author");
    api.getCase.mockResolvedValue(detail({ helper_count: 0, waiting_count: 1 }));
    api.listCaseHelpers.mockResolvedValue([person("r", "Ravi Kumar", "pending")]);
    api.acceptHelper.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<CaseDetailPage />);
    await screen.findByRole("button", { name: "Accept Ravi Kumar" });
    click("Accept Ravi Kumar");
    click("Yes, accept");
    expect(await screen.findByText("We couldn't add them. Try again.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Accept Ravi Kumar" })));
  });

  it("sends no chat request when a second tap on \"Not now\" lands on the next person's button", async () => {
    signIn("author");
    api.getCase.mockResolvedValue(detail({ helper_count: 0, waiting_count: 2 }));
    api.listCaseHelpers.mockResolvedValue([person("r", "Ravi Kumar", "pending"), person("m", "Meera Shah", "pending")]);
    requestConsent.mockResolvedValue({});
    render(<CaseDetailPage />);
    await screen.findByRole("button", { name: "Accept Ravi Kumar" });
    click("Accept Ravi Kumar");
    click("Not now");
    click("Ask to chat with Meera Shah");
    expect(requestConsent).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 550));
    click("Ask to chat with Meera Shah");
    expect(requestConsent).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/chat in messages once meera shah accepts/i)).toBeTruthy();
  });

  it("goes back to the button when leaving couldn't be sent", async () => {
    signIn("h");
    api.getCase.mockResolvedValue(detail({ viewer_is_helper: true }));
    api.withdrawHelp.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<CaseDetailPage />);
    await screen.findByRole("button", { name: "Stop helping" });
    click("Stop helping");
    click("Stop helping");
    expect(await screen.findByText("We couldn't take you off this case. Try again.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Stop helping" })));
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("offers nothing that an API a version behind would refuse, or do without asking the author", async () => {
    signIn("s", "admin");
    const owner = { id: "c", name: "Vik Rao", verification_level: 1 };
    api.getCase.mockResolvedValue(detail({ owner, viewer_has_offered: undefined }));
    const { unmount } = render(<CaseDetailPage />);
    await loaded();
    expect(button(/join/i)).toBeNull();
    unmount();

    signIn("author");
    render(<CaseDetailPage />);
    expect(await screen.findByText("Coordinator")).toBeTruthy();
    expect(button(/remove/i)).toBeNull();
  });

  it("lets the author end coordinating, which shows the address too", async () => {
    signIn("author");
    const owner = { id: "c", name: "Vik Rao", verification_level: 1 };
    api.getCase.mockResolvedValue(detail({ owner, helper_count: 0, waiting_count: 0 }));
    api.updateCaseOwner.mockResolvedValue(detail({ helper_count: 0, waiting_count: 0 }));
    render(<CaseDetailPage />);
    await screen.findByRole("button", { name: "Remove Vik Rao as coordinator" });
    click("Remove Vik Rao as coordinator");
    expect(api.updateCaseOwner).not.toHaveBeenCalled();
    api.getCase.mockResolvedValue(detail({ helper_count: 0, waiting_count: 0 }));
    click("Yes, remove");
    expect(await screen.findByText("Vik Rao doesn't coordinate your case any more.")).toBeTruthy();
    expect(api.updateCaseOwner).toHaveBeenCalledWith("t", "k1", null, "c");
    expect(screen.queryByText("Coordinator")).toBeNull();
  });

  it("asks again about a coordinator who took over while the question was open", async () => {
    signIn("author");
    const led = (id: string, name: string) => detail({ owner: { id, name, verification_level: 1 }, helper_count: 0, waiting_count: 0 });
    api.getCase.mockResolvedValue(led("c", "Vik Rao"));
    render(<CaseDetailPage />);
    await screen.findByRole("button", { name: "Remove Vik Rao as coordinator" });
    click("Remove Vik Rao as coordinator");
    api.getCase.mockResolvedValue(led("d", "Meera Shah"));
    act(() => useAuthStore.setState({ accessToken: "t2" }));
    expect(await screen.findByRole("button", { name: "Remove Meera Shah as coordinator" })).toBeTruthy();
    expect(button(/yes, remove/i)).toBeNull();
  });

  it("gives nobody else a button to remove the coordinator", async () => {
    signIn("s", "admin");
    api.getCase.mockResolvedValue(detail({ owner: { id: "c", name: "Vik Rao", verification_level: 1 } }));
    render(<CaseDetailPage />);
    expect(await screen.findByText("Coordinator")).toBeTruthy();
    expect(button(/remove/i)).toBeNull();
  });

  it("lets the author ask someone to chat before they decide", async () => {
    signIn("author");
    api.getCase.mockResolvedValue(detail({ helper_count: 0, waiting_count: 1 }));
    api.listCaseHelpers.mockResolvedValue([person("r", "Ravi Kumar", "pending")]);
    requestConsent.mockResolvedValue({});
    render(<CaseDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask to chat with Ravi Kumar" }));
    expect(await screen.findByText(/chat in messages once ravi kumar accepts/i)).toBeTruthy();
    expect(requestConsent).toHaveBeenCalledWith("t", "r", "p1");
    expect(button(/ask to chat/i)).toBeNull();
    expect(button(/accept ravi kumar/i)).toBeTruthy();
  });

  it("takes a helper off the case only after a second look", async () => {
    signIn("author");
    api.getCase.mockResolvedValue(detail({ waiting_count: 0 }));
    api.listCaseHelpers.mockResolvedValue([person("r", "Ravi Kumar", "active")]);
    api.withdrawHelp.mockResolvedValue({});
    render(<CaseDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Ravi Kumar" }));
    expect(api.withdrawHelp).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: /take ravi kumar off/i }).textContent).toMatch(/unless they checked your request.*can't ask again for a week/i);
    // Focus moves into the question, on the safe answer, and back out again.
    const keep = screen.getByRole("button", { name: "Keep" });
    expect(document.activeElement).toBe(keep);
    fireEvent.click(keep);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove Ravi Kumar" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Ravi Kumar" }));
    api.getCase.mockResolvedValue(detail({ helper_count: 0, waiting_count: 0 }));
    fireEvent.click(screen.getByRole("button", { name: "Take off the case" }));
    await waitFor(() => expect(screen.queryByText("Ravi Kumar")).toBeNull());
    expect(api.withdrawHelp).toHaveBeenCalledWith("t", "k1", "r");
  });

  it("shows the list as it is when an answer comes too late", async () => {
    signIn("author");
    api.getCase.mockResolvedValue(detail({ helper_count: 0, waiting_count: 1 }));
    api.listCaseHelpers.mockResolvedValue([person("r", "Ravi Kumar", "pending")]);
    api.acceptHelper.mockRejectedValue(new ApiError("This offer isn't waiting for an answer any more", 409));
    render(<CaseDetailPage />);
    const accept = await screen.findByRole("button", { name: "Accept Ravi Kumar" });
    api.getCase.mockResolvedValue(detail({ helper_count: 0, waiting_count: 0 }));
    fireEvent.click(accept);
    click("Yes, accept");
    expect(await screen.findByText(/isn't waiting for an answer any more/i)).toBeTruthy();
    expect(button(/ravi kumar/i)).toBeNull();
  });

  it("tells staff who got a no when they can ask again", async () => {
    signIn("s", "admin");
    api.getCase.mockResolvedValue(detail({ ask_again_at: "2027-01-03T10:45:00Z" }));
    render(<CaseDetailPage />);
    // True after a no, and after being taken off the case.
    expect(await screen.findByText(/you're not one on this case now\. you can ask again from 3 jan/i)).toBeTruthy();
    expect(button(/ask to join/i)).toBeNull();
  });

  it("says so when the list of people can't load, and still shows the case", async () => {
    signIn("author");
    api.getCase.mockResolvedValue(detail({ waiting_count: 1 }));
    api.listCaseHelpers.mockRejectedValueOnce(new ApiError("nope", 500)).mockResolvedValueOnce([person("r", "Ravi Kumar", "pending")]);
    render(<CaseDetailPage />);
    await loaded();
    expect(await screen.findByText("We couldn't load who wants to help.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByRole("button", { name: "Accept Ravi Kumar" })).toBeTruthy();
  });

  it("shows no old answers when the case can't be read again after one", async () => {
    signIn("author");
    api.getCase.mockResolvedValue(detail({ helper_count: 0, waiting_count: 1 }));
    api.listCaseHelpers.mockResolvedValue([person("a", "Asha Rao", "pending")]);
    api.acceptHelper.mockResolvedValue({});
    render(<CaseDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept Asha Rao" }));
    api.getCase.mockRejectedValue(new ApiError("Down", 503));
    click("Yes, accept");
    expect(await screen.findByText("We couldn't load who wants to help.")).toBeTruthy();
    expect(button(/asha rao/i)).toBeNull();
  });

  it.each([
    ["pending", "Decline Asha Rao"],
    ["active", "Remove Asha Rao"],
  ] as const)("says that a no to a coordinator who is %s ends coordinating too", async (status, name) => {
    signIn("author");
    api.getCase.mockResolvedValue(detail({ waiting_count: 1, owner: { id: "a", name: "Asha Rao", verification_level: 1 } }));
    api.listCaseHelpers.mockResolvedValue([person("a", "Asha Rao", status), person("m", "Meera Shah", status)]);
    render(<CaseDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name }));
    expect(screen.getByText(/they stop coordinating this case too/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: name.replace("Asha Rao", "Meera Shah") }));
    expect(screen.queryByText(/coordinating this case too/i)).toBeNull();
  });

  it("ignores a slow, older list of people once a newer load is in", async () => {
    signIn("author");
    let finishOld: (people: CaseHelperDetail[]) => void = () => {};
    api.getCase.mockResolvedValueOnce(detail({ waiting_count: 0 })).mockResolvedValue(detail({ helper_count: 0, waiting_count: 0 }));
    api.listCaseHelpers.mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }));
    api.addCaseNote.mockResolvedValue({
      id: "n1", body: "All sorted.", author: { id: "h", name: "Rahul Verma", verification_level: 1 }, created_at: "2026-12-27T09:00:00Z",
    });
    render(<CaseDetailPage />);
    await loaded();
    fireEvent.change(screen.getByLabelText("Add a note"), { target: { value: "All sorted." } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await screen.findByText("Note added.");

    await act(async () => finishOld([person("r", "Ravi Kumar", "active")]));
    expect(screen.queryByText("Ravi Kumar")).toBeNull();
  });
});
