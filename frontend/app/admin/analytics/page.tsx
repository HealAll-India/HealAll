"use client";

import { useEffect, useState } from "react";
import { CalendarDays, CircleAlert, Eye, HandHeart, Info, RefreshCw, UserCheck, UserPlus, Users, type LucideIcon } from "lucide-react";

import { LimitMeter } from "@/components/admin/limit-meter";
import { MonthChart } from "@/components/admin/month-chart";
import { StaffOnly } from "@/components/admin/staff-only";
import { canOpenStaffPage } from "@/components/layout/nav-config";
import { AuthRequired } from "@/components/ui/auth-required";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { getUsageAnalytics } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/client";
import { PLAN_LIMITS } from "@/lib/data/plan-limits";
import { VISITORS_SHOWN_FROM, longDate } from "@/lib/data/visitors";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { MonthlyUsage, UsageAnalyticsResponse } from "@/lib/types/api";

const NO_ROLES: readonly string[] = [];
const MB = 1024 ** 2;

type Column = { key: Exclude<keyof MonthlyUsage, "month">; label: string };

const COLUMNS: readonly Column[] = [
  { key: "new_members", label: "New members" },
  { key: "total_members", label: "All members" },
  { key: "active_members", label: "Active members" },
  { key: "requests", label: "Requests" },
  { key: "offers", label: "Offers of help" },
  { key: "comments", label: "Comments" },
  { key: "messages", label: "Messages" },
  { key: "resolved", label: "Cases closed" },
  { key: "code_emails", label: "Code emails" },
];

function exact(n: number): string {
  return n.toLocaleString("en-IN");
}

function monthLabel(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

function megabytes(bytes: number): string {
  return bytes < MB ? "Under 1 MB" : `${exact(Math.round(bytes / MB))} MB`;
}

function Tile({ Icon, label, value, hint }: { Icon: LucideIcon; label: string; value: string; hint: string }) {
  return (
    <div className="stat-tile">
      <dt className="stat-tile__label">
        <Icon size={16} aria-hidden="true" />
        {label}
      </dt>
      <dd className="stat-tile__value">{value}</dd>
      <dd className="stat-tile__hint">{hint}</dd>
    </div>
  );
}

function shownHint(total: number, from: number): string {
  return total >= from ? "Shown on the home page" : `On the home page from ${exact(from)}`;
}

/** Nothing until the API that counts visitors is live. */
function Visitors({ data }: { data: UsageAnalyticsResponse }) {
  const { visitors_today: today, visitors_all_time: allTime, visitors_counted_from: from } = data;
  if (today === undefined || allTime === undefined) return null;

  return (
    <section className="admin-section" aria-labelledby="visitors-title">
      <h2 id="visitors-title" className="section-title">
        Visitors
      </h2>
      <dl className="stat-grid">
        <Tile Icon={CalendarDays} label="Today" value={exact(today)} hint={shownHint(today, VISITORS_SHOWN_FROM.today)} />
        <Tile Icon={Eye} label="All time" value={exact(allTime)} hint={shownHint(allTime, VISITORS_SHOWN_FROM.allTime)} />
      </dl>
      <p className="analytics-note">
        {from ? `Counted from ${longDate(from)}. ` : "Counting starts with the next visitor. "}
        Anyone who scrolls, taps or types counts once a day, members included. Someone who uses two browsers, or clears
        their browser&apos;s data, counts again, and people who share a browser count once, so read these as close, not
        exact. The day starts at midnight in India.
      </p>
    </section>
  );
}

function AnalyticsSkeleton() {
  return (
    <div className="admin-sections" role="status" aria-live="polite">
      <span className="sr-only">Loading analytics…</span>
      <div className="stat-grid" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="stat-tile">
            <Skeleton width="90px" />
            <Skeleton className="skeleton--title" width="64px" />
          </div>
        ))}
      </div>
    </div>
  );
}

function Report({ data }: { data: UsageAnalyticsResponse }) {
  const { months } = data;
  const now = months[months.length - 1];
  if (!now) return null;
  const before = months[months.length - 2];
  const versus = (key: "new_members" | "requests") =>
    before ? `${exact(before[key])} in all of ${monthLabel(before.month)}` : "The first month";
  const points = (key: Column["key"]) => months.map((m) => ({ month: m.month, value: m[key] }));
  const activeShare =
    now.active_members !== null && now.total_members > 0
      ? `${Math.min(100, Math.round((now.active_members / now.total_members) * 100))}% of members`
      : "Not counted yet";
  const activeHint = data.active_counted_from
    ? `Opened HealAll at least once. Counted from ${monthLabel(data.active_counted_from)}, so that month is incomplete.`
    : "Counting starts the next time a member opens HealAll.";

  return (
    <div className="admin-sections">
      <section className="admin-section" aria-labelledby="month-title">
        <h2 id="month-title" className="section-title">
          {monthLabel(now.month)} so far
        </h2>
        <dl className="stat-grid">
          <Tile Icon={Users} label="All members" value={exact(now.total_members)} hint="Everyone with an account today" />
          <Tile Icon={UserPlus} label="New members" value={exact(now.new_members)} hint={versus("new_members")} />
          <Tile
            Icon={UserCheck}
            label="Active members"
            value={now.active_members === null ? "–" : exact(now.active_members)}
            hint={activeShare}
          />
          <Tile Icon={HandHeart} label="Requests" value={exact(now.requests)} hint={versus("requests")} />
        </dl>
      </section>

      <Visitors data={data} />

      <section className="admin-section" aria-labelledby="limits-title">
        <h2 id="limits-title" className="section-title">
          Room to grow
        </h2>
        <ul className="limit-list">
          <LimitMeter
            label="Sign-in emails, busiest day this month"
            used={now.code_emails_busiest_day}
            limit={PLAN_LIMITS.emailsPerDay}
            amount={`${exact(now.code_emails_busiest_day)} of ${exact(PLAN_LIMITS.emailsPerDay)} a day`}
            consequence="Past the limit, people may not get their sign-in code. Welcome emails count too and aren't in this number."
          />
          <LimitMeter
            label="Sign-in emails this month"
            used={now.code_emails}
            limit={PLAN_LIMITS.emailsPerMonth}
            amount={`${exact(now.code_emails)} of ${exact(PLAN_LIMITS.emailsPerMonth)} a month`}
            consequence="The same limit, counted over the month."
          />
          <LimitMeter
            label="Database"
            used={data.database_bytes}
            limit={PLAN_LIMITS.databaseBytes}
            amount={`${megabytes(data.database_bytes)} of ${exact(PLAN_LIMITS.databaseBytes / MB)} MB`}
            consequence="Past the limit, nobody can post, message or join."
          />
        </ul>
        <p className="analytics-note">
          Photos on requests take {megabytes(data.photo_bytes).toLowerCase().replace("mb", "MB")}. The limits are what Resend&apos;s
          and Neon&apos;s free plans allow. This page can&apos;t see database hours (Neon), Redis commands (Upstash) or AWS
          spending: check those on each provider&apos;s site.
        </p>
      </section>

      <section className="admin-section" aria-labelledby="trends-title">
        <h2 id="trends-title" className="section-title">
          Month by month
        </h2>
        <div className="month-chart-grid">
          <MonthChart title="New members" points={points("new_members")} />
          <MonthChart title="Active members" hint={activeHint} points={points("active_members")} />
          <MonthChart title="Requests for help" points={points("requests")} />
          <MonthChart title="Offers of help" points={points("offers")} />
        </div>
      </section>

      <section className="admin-section" aria-labelledby="table-title">
        <h2 id="table-title" className="section-title">
          All the numbers
        </h2>
        <div className="usage-table-wrap" role="region" aria-labelledby="table-title" tabIndex={0}>
          <table className="usage-table">
            <thead>
              <tr>
                <th scope="col">Month</th>
                {COLUMNS.map((c) => (
                  <th key={c.key} scope="col">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...months].reverse().map((m) => (
                <tr key={m.month}>
                  <th scope="row">
                    {monthLabel(m.month)}
                    {m === now ? " so far" : ""}
                  </th>
                  {COLUMNS.map((c) => {
                    const value = m[c.key];
                    return <td key={c.key}>{value === null ? "Not counted" : exact(value)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="analytics-note">
          Offers of help count chat offers and asks to join a case. Months follow India time, and
          sign-in emails follow UTC. Deleted accounts, and what they posted, drop out of past
          months, except for active members. These are totals only: no cookies, and nothing about any one member.
        </p>
      </section>
    </div>
  );
}

export default function AdminAnalyticsPage() {
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  const roles = useAuthStore((s) => s.user?.roles) ?? NO_ROLES;
  const allowed = canOpenStaffPage("/admin/analytics", roles);

  const [data, setData] = useState<UsageAnalyticsResponse | null>(null);
  const [error, setError] = useState<{ message: string; notLive: boolean } | null>(null);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    if (!token || !allowed) return;
    let current = true;
    getUsageAnalytics(token)
      .then((res) => {
        if (!current) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (!current) return;
        setError({
          message: err instanceof ApiError ? err.message : "We couldn't load the analytics.",
          // The website can go live before the API that counts these.
          notLive: err instanceof ApiError && err.status === 404,
        });
      });
    return () => {
      current = false;
    };
  }, [token, allowed, reloads]);

  if (!hydrated) return null;
  if (!token) return <AuthRequired />;

  // The last numbers stay on screen while new ones load.
  const reload = () => setReloads((n) => n + 1);

  return (
    <main className="page admin-page">
      <PageHeader
        title="Analytics"
        subtitle="Members and usage per month, to plan for growth."
        actions={
          allowed ? (
            <button type="button" className="ghost btn-sm" onClick={reload}>
              <RefreshCw size={16} aria-hidden="true" />
              Refresh
            </button>
          ) : null
        }
      />

      {!allowed ? (
        <StaffOnly who="admins" />
      ) : error?.notLive ? (
        <div className="notice notice--info" role="status">
          <Info size={18} aria-hidden="true" />
          <p>Analytics will show here once the next server update is live.</p>
        </div>
      ) : (
        <>
          {error ? (
            <div className="notice notice--error" role="alert">
              <CircleAlert size={18} aria-hidden="true" />
              <p>{error.message}</p>
              <button type="button" className="ghost btn-sm" onClick={reload}>
                Try again
              </button>
            </div>
          ) : null}
          {data ? <Report data={data} /> : error ? null : <AnalyticsSkeleton />}
        </>
      )}
    </main>
  );
}
