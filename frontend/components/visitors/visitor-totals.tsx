"use client";

import { Users } from "lucide-react";

import { VISITORS_SHOWN_FROM, indiaDay, longDate } from "@/lib/data/visitors";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { LandingStatsResponse } from "@/lib/types/public";

function exact(n: number): string {
  return n.toLocaleString("en-IN");
}

type Totals = Pick<LandingStatsResponse, "visitors_day" | "visitors_today" | "visitors_all_time" | "visitors_since">;

/** The home page's visitor line. Shows only totals that have grown enough, or nothing. */
export function VisitorTotals({
  stats,
  shownFrom = VISITORS_SHOWN_FROM,
}: {
  stats: Totals;
  shownFrom?: { today: number; allTime: number };
}) {
  const hydrated = useHydrated();
  const { visitors_day: day, visitors_today: today = 0, visitors_all_time: allTime = 0, visitors_since: since } = stats;

  // The page is cached, so the first person after midnight can get yesterday's
  // copy. Only the browser knows the date now: never call yesterday "today".
  const showToday = hydrated && day === indiaDay() && today >= shownFrom.today;
  const showAllTime = Boolean(since) && allTime >= shownFrom.allTime;
  if (!showToday && !showAllTime) return null;

  return (
    <p className="visitor-totals">
      <Users size={16} aria-hidden="true" />
      <span className="visitor-totals__numbers">
        {showToday ? (
          <span>
            <strong>{exact(today)}</strong> {today === 1 ? "visitor" : "visitors"} today
          </span>
        ) : null}
        {showAllTime && since ? (
          <span>
            <strong>{exact(allTime)}</strong> {allTime === 1 ? "visitor" : "visitors"} since {longDate(since)}
          </span>
        ) : null}
      </span>
    </p>
  );
}
