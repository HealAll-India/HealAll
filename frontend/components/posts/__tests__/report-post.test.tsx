import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ createReport: vi.fn() }));
vi.mock("@/lib/api/moderation", () => api);

import { ReportPost } from "@/components/posts/report-post";

beforeEach(() => vi.clearAllMocks());

function openForm() {
  render(<ReportPost token="t" postId="p1" />);
  fireEvent.click(screen.getByRole("button", { name: /report this post/i }));
}

describe("Report this post", () => {
  it("sends the reason and note to moderators, then thanks the member", async () => {
    api.createReport.mockResolvedValue({});
    openForm();
    fireEvent.change(screen.getByLabelText(/what's wrong/i), { target: { value: "fraud" } });
    fireEvent.change(screen.getByLabelText(/anything else/i), { target: { value: "  Asks for a UPI payment  " } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send report" })));
    expect(api.createReport).toHaveBeenCalledWith("t", {
      target_type: "post",
      target_id: "p1",
      reason: "fraud",
      description: "Asks for a UPI payment",
    });
    expect(screen.getByRole("status").textContent).toMatch(/moderator will look/);
  });

  it("shows the emergency number when someone may be in danger", () => {
    openForm();
    fireEvent.change(screen.getByLabelText(/what's wrong/i), { target: { value: "crisis" } });
    expect(screen.getByText("112")).toBeTruthy();
  });

  it("keeps the form open and says why when the report fails", async () => {
    api.createReport.mockRejectedValue(new Error("offline"));
    openForm();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send report" })));
    expect(screen.getByRole("alert").textContent).toMatch(/couldn't send your report/i);
    expect(screen.getByRole("button", { name: "Send report" })).toBeTruthy();
  });
});
