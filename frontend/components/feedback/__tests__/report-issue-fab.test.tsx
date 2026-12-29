import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ submitIssueReport: vi.fn() }));
vi.mock("@/lib/api/issue-reports", () => api);

import { ReportIssueFab } from "@/components/feedback/report-issue-fab";

beforeEach(() => vi.clearAllMocks());

function open() {
  render(<ReportIssueFab />);
  fireEvent.click(screen.getByRole("button", { name: "Report an issue" }));
}

describe("Report an issue", () => {
  it("sends the description, an optional email and the page, then thanks the person", async () => {
    api.submitIssueReport.mockResolvedValue({ ok: true, partial: true, issue_url: null });
    open();
    fireEvent.change(screen.getByRole("textbox", { name: "What went wrong" }), { target: { value: "The map does not load on my phone." } });
    await act(async () => fireEvent.submit(screen.getByRole("button", { name: "Send" }).closest("form")!));
    expect(api.submitIssueReport).toHaveBeenCalledWith(expect.objectContaining({ description: "The map does not load on my phone.", website: "" }));
    expect(screen.getByText(/your report is logged/i)).toBeTruthy();
  });

  it("refuses a description that's too short without calling the API", async () => {
    open();
    fireEvent.change(screen.getByRole("textbox", { name: "What went wrong" }), { target: { value: "bad" } });
    await act(async () => fireEvent.submit(screen.getByRole("button", { name: "Send" }).closest("form")!));
    expect(api.submitIssueReport).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/at least 10 characters/);
  });

  it("says so when the report couldn't be sent", async () => {
    api.submitIssueReport.mockRejectedValue(new Error("offline"));
    open();
    fireEvent.change(screen.getByRole("textbox", { name: "What went wrong" }), { target: { value: "Something broke on the feed page." } });
    await act(async () => fireEvent.submit(screen.getByRole("button", { name: "Send" }).closest("form")!));
    expect(screen.queryByText(/your report is logged/i)).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/couldn't send/i);
  });
});
