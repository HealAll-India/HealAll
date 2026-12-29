import { Tag } from "lucide-react";

import { MEMBER_TAGS } from "@/lib/data/members";

/**
 * A tag the member gave themselves. Plain and grey with a tag icon, so it
 * can't be taken for the verified badge, which HealAll stands behind.
 */
export function MemberTag({ tag }: { tag: string | null | undefined }) {
  const label = tag ? MEMBER_TAGS[tag] : undefined;
  if (!label) return null;
  return (
    <span className="member-tag" title="Chosen by the member">
      <Tag size={13} aria-hidden="true" />
      <span className="sr-only">Their own tag: </span>
      {label}
    </span>
  );
}
