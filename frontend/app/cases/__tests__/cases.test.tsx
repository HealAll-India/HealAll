import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/lib/stores/auth-store";
import type { CaseResponse, UserInfo } from "@/lib/types/api";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const api = vi.hoisted(() => ({ listCases: vi.fn() }));
vi.mock("@/lib/api/cases", () => api);

import CasesPage from "@/app/cases/page";

function item(over: Partial<CaseResponse> = {}): CaseResponse {
  return {
    id: "c1",
    post: { id: "p1", title: "Need O+ blood", category: "urgent", urgency: "critical", city: "Pune", author_id: "u2" },
    owner: { id: "u2", name: "Ravi Kumar" } as CaseResponse["owner"],
    status: "active",
    helper_count: 1,
    closure_requested_by: null,
    closure_requested_at: null,
    closed_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.getState().setSession("t", { id: "me", name: "Asha Rao", roles: ["member"] } as UserInfo);
});

describe("CasesPage", () => {
  it("shows real case statuses in words", async () => {
    api.listCases.mockResolvedValue({ items: [item(), item({ id: "c2", status: "closure_requested" })], page: 1, per_page: 20, total: 2, has_next: false });
    await act(async () => render(<CasesPage />));
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Closing")).toBeInTheDocument();
    expect(screen.getAllByText(/1 helper/).length).toBe(2);
    expect(screen.getAllByRole("link", { name: /Need O\+ blood/ })[0]).toHaveAttribute("href", "/cases/c1");
  });

  it("says when the request is yours", async () => {
    api.listCases.mockResolvedValue({ items: [item({ owner: { id: "me", name: "Asha Rao" } as CaseResponse["owner"] })], page: 1, per_page: 20, total: 1, has_next: false });
    await act(async () => render(<CasesPage />));
    expect(screen.getByText("Your request")).toBeInTheDocument();
  });

  it("offers more when there are more pages", async () => {
    api.listCases.mockResolvedValue({ items: [item()], page: 1, per_page: 20, total: 30, has_next: true });
    await act(async () => render(<CasesPage />));
    expect(screen.getByRole("button", { name: "Show more" })).toBeInTheDocument();
  });

  it("shows an empty state with a way to the feed", async () => {
    api.listCases.mockResolvedValue({ items: [], page: 1, per_page: 20, total: 0, has_next: false });
    await act(async () => render(<CasesPage />));
    expect(screen.getByText("No cases yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Browse requests" })).toHaveAttribute("href", "/feed");
  });
});
