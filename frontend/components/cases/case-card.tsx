import Link from "next/link";
import { ChevronRight, HandHelping, MapPin, Users } from "lucide-react";

import { CaseStatusBadge } from "@/components/cases/case-status-badge";
import { CategoryBadge, UrgencyBadge } from "@/components/ui/post-badges";
import { plural, relativeTime } from "@/lib/format";
import type { CaseResponse, UserInfo } from "@/lib/types/api";
import { caseAccess, PART_LABEL } from "@/lib/ui/case-access";

interface Props {
  item: CaseResponse;
  viewer: Pick<UserInfo, "id" | "roles">;
}

/** One case in the list. The title link stretches over the whole card. */
export function CaseCard({ item, viewer }: Props) {
  const part = PART_LABEL[caseAccess(item, viewer).part];
  const open = item.status !== "closed";
  const waiting = item.waiting_count ?? 0;

  return (
    <article className="case-card">
      <div className="case-card__top">
        <CaseStatusBadge status={item.status} />
        {/* Nothing about a closed case is urgent any more. */}
        {open ? <UrgencyBadge urgency={item.post.urgency} /> : null}
        <time className="case-card__time" dateTime={item.updated_at}>
          <span className="sr-only">Updated </span>
          {relativeTime(item.updated_at)}
        </time>
      </div>

      <h2 className="case-card__title">
        <Link href={`/cases/${item.id}`} className="case-card__link">
          {item.post.title}
        </Link>
      </h2>

      {waiting > 0 ? (
        <p className="case-card__waiting">
          <HandHelping size={16} aria-hidden="true" />
          {waiting === 1 ? "1 person wants to help" : `${waiting} people want to help`}
        </p>
      ) : null}

      <div className="case-card__foot">
        <div className="meta-row">
          {part ? <span className="case-card__part">{part}</span> : null}
          <CategoryBadge category={item.post.category} />
          <span className="meta-row__item">
            <MapPin size={16} aria-hidden="true" />
            {item.post.city}
          </span>
          <span className="meta-row__item">
            <Users size={16} aria-hidden="true" />
            {item.helper_count > 0 ? plural(item.helper_count, "helper") : open ? "No helpers yet" : "No helpers"}
          </span>
        </div>
        <ChevronRight className="case-card__chevron" size={18} aria-hidden="true" />
      </div>
    </article>
  );
}
