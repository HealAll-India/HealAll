import { CircleCheck, Clock } from "lucide-react";

import { outcomeLabel } from "@/components/cases/case-close-form";
import type { CaseResponse } from "@/lib/types/api";
import type { CaseAccess } from "@/lib/ui/case-access";

interface Props {
  item: CaseResponse;
  viewerId: string;
  access: CaseAccess;
  busy: boolean;
  onReopen: () => void;
}

/**
 * Says where closing stands: asked for (and by whom), or done. Always on the page, empty while the
 * case is open: a screen reader only announces a change to a status that was already there.
 */
export function CaseClosure({ item, viewerId, access, busy, onReopen }: Props) {
  const closed = item.status === "closed";
  const asked = item.status === "closure_requested";
  const reason = asked ? item.closure_request : null;
  const outcome = reason ? outcomeLabel(reason.resolution_type) : null;
  const tone = closed ? "notice--success" : "notice--warning";

  return (
    <div className={closed || asked ? `notice ${tone} case-closure` : "sr-only"}>
      {closed ? <CircleCheck size={20} aria-hidden="true" /> : asked ? <Clock size={20} aria-hidden="true" /> : null}
      <div role="status" className="case-closure__text">
        {closed ? (
          <p><strong>This case is closed.</strong> Thank you to everyone who helped.</p>
        ) : asked ? (
          <p><strong>{whoAsked(item, viewerId)} to close this case.</strong> {whatNow(access)}</p>
        ) : null}
        {asked && !reason && access.canClose ? (
          <p>We can&apos;t show their reason. Check with the people on this case before you close it.</p>
        ) : null}
        {reason ? (
          <blockquote className="case-closure__reason">
            {outcome ? <strong>{outcome}</strong> : null}
            {reason.remarks}
          </blockquote>
        ) : null}
      </div>
      {access.canReopen ? (
        <button type="button" className="ghost btn-sm" onClick={onReopen} disabled={busy}>
          {closed ? "Reopen" : "Keep it open"}
        </button>
      ) : null}
    </div>
  );
}

function whoAsked(item: CaseResponse, viewerId: string): string {
  const by = item.closure_requested_by;
  if (by === viewerId) return "You asked";
  if (by === item.post.author_id) return "The person who asked for help wants";
  if (by && by === item.owner?.id) return `${item.owner.name} asked`;
  return "Someone on the case asked";
}

function whatNow({ canClose, closesDirectly }: CaseAccess): string {
  if (canClose) return "Close it below, or keep it open.";
  // Staff, while the API is a version behind.
  if (closesDirectly) return "HealAll is being updated, so you can't answer yet. Reload this page in a few minutes.";
  return "It stays open until a verifier confirms.";
}
