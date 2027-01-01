import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { niceMax } from "@/components/admin/month-chart";
import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { MonthlyUsage, UsageAnalyticsResponse, UserInfo } from "@/lib/types/api";

const api = vi.hoisted(() => ({ getUsageAnalytics: vi.fn() }));
vi.mock("@/lib/api/admin", () => api);

import AdminAnalyticsPage from "@/app/admin/analytics/page";

function month(iso: string, over: Partial<MonthlyUsage> = {}): MonthlyUsage {
  return {
    month: iso, new_members: 0, total_members: 0, active_members: null, requests: 0, offers: 0, comments: 0,
    messages: 0, resolved: 0, code_emails: 0, code_emails_busiest_day: 0, ...over,
  };
}

const USAGE: UsageAnalyticsResponse = {
  months: [
    month("2026-11-01", { new_members: 340, total_members: 1240, requests: 61 }),
    month("2026-12-01", {
      new_members: 210, total_members: 1450, active_members: 580, requests: 44, code_emails: 900, code_emails_busiest_day: 93,
    }),
  ],
  active_counted_from: "2026-12-01",
  database_bytes: 48 * 1024 ** 2,
  photo_bytes: 120 * 1024 ** 2,
};

function signIn(roles: string[]) {
  useAuthStore.getState().setSession("t", { id: "me", name: "Asha Rao", roles } as UserInfo);
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.getState().clearSession();
});

describe("AdminAnalyticsPage", () => {
  it("shows every month newest first, and says when active members weren't counted", async () => {
    signIn(["admin"]);
    api.getUsageAnalytics.mockResolvedValue(USAGE);
    render(<AdminAnalyticsPage />);

    const rows = within(await screen.findByRole("table")).getAllByRole("row");
    expect(within(rows[1]).getByRole("rowheader")).toHaveTextContent("December 2026 so far");
    expect(within(rows[1]).getByText("1,450")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Not counted")).toBeInTheDocument();
    expect(screen.getByText("40% of members")).toBeInTheDocument();
    expect(screen.getByText("340 in all of November 2026")).toBeInTheDocument();
  });

  it("shows visitors, and whether the home page shows them yet", async () => {
    signIn(["admin"]);
    api.getUsageAnalytics.mockResolvedValue({
      ...USAGE, visitors_today: 7, visitors_all_time: 1100, visitors_counted_from: "2026-12-29",
    });
    render(<AdminAnalyticsPage />);

    const visitors = within(await screen.findByRole("region", { name: "Visitors" }));
    expect(visitors.getByText("7")).toBeInTheDocument();
    expect(visitors.getByText("On the home page from 10")).toBeInTheDocument();
    expect(visitors.getByText("1,100")).toBeInTheDocument();
    expect(visitors.getByText("Shown on the home page")).toBeInTheDocument();
    expect(visitors.getByText(/Counted from 29 December 2026/)).toBeInTheDocument();
  });

  it("leaves visitors out until the API counts them", async () => {
    signIn(["admin"]);
    api.getUsageAnalytics.mockResolvedValue(USAGE);
    render(<AdminAnalyticsPage />);
    await screen.findByRole("table");
    expect(screen.queryByRole("heading", { name: "Visitors" })).toBeNull();
  });

  it("warns in words when a limit is close", async () => {
    signIn(["admin"]);
    api.getUsageAnalytics.mockResolvedValue(USAGE);
    render(<AdminAnalyticsPage />);

    expect(await screen.findByRole("meter", { name: /busiest day/ })).toHaveAttribute("aria-valuetext", "93 of 100 a day");
    expect(screen.getByText("Almost full")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Database" })).toHaveAttribute("aria-valuetext", "48 MB of 1,024 MB");
  });

  it("tells members without the admin role, without asking the API", () => {
    signIn(["moderator"]);
    render(<AdminAnalyticsPage />);

    expect(screen.getByRole("heading", { name: "For admins only" })).toBeInTheDocument();
    expect(api.getUsageAnalytics).not.toHaveBeenCalled();
  });

  it("explains itself when the website is live before the API", async () => {
    signIn(["admin"]);
    api.getUsageAnalytics.mockRejectedValue(new ApiError("Not Found", 404));
    render(<AdminAnalyticsPage />);

    expect(await screen.findByText(/once the next server update is live/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offers a retry when loading fails", async () => {
    signIn(["head_admin"]);
    api.getUsageAnalytics.mockRejectedValueOnce(new ApiError("Service unavailable", 503)).mockResolvedValueOnce(USAGE);
    render(<AdminAnalyticsPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("niceMax", () => {
  it.each([[0, 2], [2, 2], [7, 8], [10, 10], [130, 200], [610, 800], [950, 1000]])("%i rounds up to %i", (value, max) => {
    expect(niceMax(value)).toBe(max);
  });
});
