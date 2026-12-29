import { apiGet } from "@/lib/api/client";
import type { MemberListPage } from "@/lib/types/api";

/** Going back to the list, or to a filter just used, asks the API nothing for this long. */
export const MEMBERS_KEPT_MS = 60_000;
/** Pages kept at most: enough for a long look around. */
const MAX_KEPT = 100;

export interface MembersQuery {
  city: string;
  skill: string;
  cursor?: string;
}

/**
 * Pages seen in the last minute, in this tab's memory only. Never in storage:
 * other people's names must not stay on a shared computer.
 */
const kept = new Map<string, { at: number; page: MemberListPage }>();
let forgotten = 0;

/** Forget the pages kept here: after a block, a sign-out, or a change to the member's own profile. */
export function forgetMembers(): void {
  kept.clear();
  forgotten += 1;
}

/** One page of the member list. `memberId` keeps one account's pages from another's. */
export async function listMembers(token: string, memberId: string, query: MembersQuery): Promise<MemberListPage> {
  const key = JSON.stringify([memberId, query.city, query.skill, query.cursor ?? ""]);
  const known = kept.get(key);
  if (known && Date.now() - known.at < MEMBERS_KEPT_MS) return known.page;

  const before = forgotten;
  const page = await apiGet<MemberListPage>("/v1/members", { token, query: { ...query } });
  if (before === forgotten) {
    kept.delete(key);
    kept.set(key, { at: Date.now(), page });
    if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value as string);
  }
  return page;
}
