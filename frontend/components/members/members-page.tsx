"use client";

import Link from "next/link";
import { CircleAlert, HandHeart, MapPin, Search } from "lucide-react";

import { InviteCodeForm } from "@/components/profile/invite-code-form";
import { AuthRequired } from "@/components/ui/auth-required";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { VerifiedBadge } from "@/components/ui/verified-badge";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { MemberCard } from "@/lib/types/api";

import { MemberTag } from "./member-tag";
import { useMembers } from "./use-members";

const SKILLS_SHOWN = 4;

export function MembersPage() {
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);

  if (!hydrated) return null;
  if (!token || !user) return <AuthRequired />;
  if (user.needs_invite) {
    return (
      <main className="page members">
        <PageHeader title="Members" subtitle="People on HealAll." />
        <section className="card stack">
          <p>You need an invite code to see who else is on HealAll.</p>
          <InviteCodeForm token={token} />
        </section>
      </main>
    );
  }
  // Keyed by account, so one member's list never shows to the next.
  return <Members key={user.id} token={token} memberId={user.id} />;
}

function Members({ token, memberId }: { token: string; memberId: string }) {
  const list = useMembers(token, memberId);
  const { filters, choices, items, loading, error } = list;
  const filtered = Boolean(filters.city || filters.skill);

  return (
    <main className="page members">
      <PageHeader title="Members" subtitle="People on HealAll, in order of name. They choose their own tags. HealAll checks only the badges." />

      {list.listed === null ? null : (
        <p className="members__you">
          {list.listed ? "Other members can see you on this list." : "You're hidden from this list."}{" "}
          <Link href="/profile#privacy">{list.listed ? "Hide me" : "Show me"}</Link>
        </p>
      )}

      <div className="members__filters">
        <label className="feed-field">
          <span className="sr-only">City</span>
          <MapPin size={18} className="feed-field__icon" aria-hidden="true" />
          <select value={filters.city} onChange={(e) => list.setFilter({ city: e.target.value })}>
            <option value="">All cities</option>
            {choices.cities.map((city) => <option key={city}>{city}</option>)}
          </select>
        </label>
        <label className="feed-field">
          <span className="sr-only">Skill</span>
          <HandHeart size={18} className="feed-field__icon" aria-hidden="true" />
          <select value={filters.skill} onChange={(e) => list.setFilter({ skill: e.target.value })}>
            <option value="">Any skill</option>
            {choices.skills.map((skill) => <option key={skill}>{skill}</option>)}
          </select>
        </label>
      </div>

      <span className="sr-only" role="status" aria-live="polite">{loading ? "Loading members…" : ""}</span>

      {items === null && loading ? <MembersSkeleton /> : null}

      {items?.length ? (
        <ul className="members__list" aria-busy={loading}>
          {/* Names repeat and the API gives no ids; the list only ever grows at the end. */}
          {items.map((member, i) => <Member key={i} member={member} />)}
        </ul>
      ) : null}

      {items?.length === 0 && !loading && !list.hasMore ? (
        <EmptyState
          Icon={Search}
          title={filtered ? "No members match these filters" : "No members to show yet"}
          action={filtered ? (
            <button type="button" className="secondary" onClick={list.clearFilters}>Clear filters</button>
          ) : undefined}
        >
          {filtered ? "Try another city or skill." : "Members show up here as they join."}
        </EmptyState>
      ) : null}

      {error ? (
        <div className="notice notice--error feed-error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <p className="feed-error__text">{error}</p>
          <button type="button" className="ghost btn-sm" onClick={list.retry}>Retry</button>
        </div>
      ) : null}

      {items && list.hasMore && !error ? (
        <button type="button" className="ghost feed-more" onClick={list.showMore} disabled={loading}>
          {loading ? "Loading more…" : "Show more members"}
        </button>
      ) : null}
    </main>
  );
}

function Member({ member }: { member: MemberCard }) {
  const more = member.skills.length - SKILLS_SHOWN;
  return (
    <li className="member">
      <Avatar name={member.name} src={member.avatar_url} size="lg" />
      <div className="member__body">
        <p className="member__name">
          {member.name}
          {member.is_you ? <span className="member__you">You</span> : null}
        </p>
        <VerifiedBadge level={member.verification_level} />
        <MemberTag tag={member.member_tag} />
        {member.city ? (
          <p className="member__city"><MapPin size={14} aria-hidden="true" /> {member.city}</p>
        ) : null}
        {member.skills.length ? (
          <ul className="member__skills" aria-label="Skills">
            {member.skills.slice(0, SKILLS_SHOWN).map((skill) => <li key={skill}>{skill}</li>)}
            {more > 0 ? <li>+{more} more</li> : null}
          </ul>
        ) : null}
      </div>
    </li>
  );
}

function MembersSkeleton() {
  return (
    <div className="members__list" aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="member">
          <Skeleton className="skeleton--avatar" />
          <div className="member__body member__body--loading">
            <Skeleton className="skeleton--title" />
            <Skeleton width="60%" />
          </div>
        </div>
      ))}
    </div>
  );
}
