import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VisitorTotals } from "@/components/visitors/visitor-totals";
import { indiaDay, nextIndiaMidnight } from "@/lib/data/visitors";

const NOW = Date.UTC(2026, 11, 29, 9, 0);
const STATS = {
  visitors_day: "2026-12-29",
  visitors_today: 1234,
  visitors_all_time: 123456,
  visitors_since: "2026-12-29",
};

beforeEach(() => void vi.spyOn(Date, "now").mockReturnValue(NOW));
afterEach(() => vi.restoreAllMocks());

describe("VisitorTotals", () => {
  it("shows both totals and when counting began", () => {
    render(<VisitorTotals stats={STATS} />);
    expect(screen.getByText(/visitors today/)).toHaveTextContent("1,234 visitors today");
    expect(screen.getByText(/visitors since/)).toHaveTextContent("1,23,456 visitors since 29 December 2026");
  });

  it("hides each total until it has grown enough", () => {
    const { container, rerender } = render(<VisitorTotals stats={{ ...STATS, visitors_today: 9, visitors_all_time: 99 }} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<VisitorTotals stats={{ ...STATS, visitors_today: 9, visitors_all_time: 100 }} />);
    expect(container).toHaveTextContent(/^100 visitors since 29 December 2026$/);
    rerender(<VisitorTotals stats={{ ...STATS, visitors_today: 10, visitors_all_time: 99 }} />);
    expect(container).toHaveTextContent(/^10 visitors today$/);
  });

  it("never calls yesterday's cached total today's", () => {
    const { container } = render(<VisitorTotals stats={{ ...STATS, visitors_day: "2026-12-28" }} />);
    expect(container).not.toHaveTextContent("today");
    expect(container).toHaveTextContent("1,23,456");
    // The cached page itself doesn't claim a day either.
    expect(renderToString(<VisitorTotals stats={STATS} />)).not.toContain("today");
  });

  it("shows nothing when the API doesn't count visitors yet", () => {
    const { container } = render(<VisitorTotals stats={{}} shownFrom={{ today: 0, allTime: 0 }} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("the day in India", () => {
  it("turns at 6:30 pm UTC", () => {
    const midnight = Date.UTC(2026, 11, 29, 18, 30);
    expect(indiaDay(midnight - 1)).toBe("2026-12-29");
    expect(indiaDay(midnight)).toBe("2026-12-30");
    expect(nextIndiaMidnight(midnight - 1)).toBe(midnight);
    expect(nextIndiaMidnight(midnight)).toBe(midnight + 86_400_000);
  });
});
