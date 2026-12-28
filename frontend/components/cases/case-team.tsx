"use client";

import { useState } from "react";
import { HandHelping, Users } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { VerifiedBadge } from "@/components/ui/verified-badge";
import { plural } from "@/lib/format";
import type { CaseResponse } from "@/lib/types/api";
import type { CaseAccess } from "@/lib/ui/case-access";

interface Props {
  item: CaseResponse;
  access: CaseAccess;
  busy: boolean;
  onOffer: () => void;
  onLeave: () => void;
}

const YOUR_PART: Record<CaseAccess["part"], string> = {
  author: "This is your request.",
  coordinator: "You're coordinating this case.",
  helper: "You're helping on this case.",
  staff: "You can see this case because of your HealAll role.",
  checker: "You can see this case because you checked the request.",
};

/** Who is on the case, the viewer's own part in it, and joining or leaving. */
export function CaseTeam({ item, access, busy, onOffer, onLeave }: Props) {
  const none = item.status === "closed" ? "No helpers" : "No helpers yet";
  const helpers = item.helper_count > 0 ? plural(item.helper_count, "helper") : none;

  return (
    <section className="card case-section" aria-labelledby="case-team-title">
      <h2 id="case-team-title" className="case-section__title">People</h2>

      <ul className="case-team">
        {item.owner ? (
          <li className="case-team__row">
            <Avatar name={item.owner.name} size="md" />
            <span className="case-team__who">
              <strong>{item.owner.name}</strong>
              <span>Coordinator</span>
            </span>
            <VerifiedBadge level={item.owner.verification_level} />
          </li>
        ) : null}
        <li className="case-team__row">
          <span className="case-team__icon" aria-hidden="true"><Users size={20} /></span>
          <span className="case-team__who">
            <strong>{helpers}</strong>
            <span>{access.part === "helper" && item.status === "closed" ? "You helped on this case." : YOUR_PART[access.part]}</span>
          </span>
        </li>
      </ul>

      {access.canOffer ? (
        <button type="button" className="case-section__action" onClick={onOffer} disabled={busy}>
          <HandHelping size={18} aria-hidden="true" /> Join as a helper
        </button>
      ) : null}

      {access.canLeave ? <LeaveCase busy={busy} onLeave={onLeave} /> : null}
    </section>
  );
}

/** On the page only while you can leave, so an old question never comes back with you. */
function LeaveCase({ busy, onLeave }: { busy: boolean; onLeave: () => void }) {
  const [confirming, setConfirming] = useState(false);
  // Changed their mind: focus goes back to the button they came from.
  const [kept, setKept] = useState(false);

  if (!confirming) {
    return (
      <button type="button" className="ghost case-section__action" autoFocus={kept} disabled={busy} onClick={() => setConfirming(true)}>
        Stop helping
      </button>
    );
  }
  return (
    <div className="notice notice--warning case-leave" role="group" aria-label="Stop helping on this case?">
      <p>
        <strong>Stop helping on this case?</strong> You won&apos;t see its notes any more, unless you&apos;re also on it in another role.
      </p>
      <div className="case-close__actions">
        <button type="button" className="danger" onClick={onLeave} disabled={busy}>Stop helping</button>
        <button
          type="button"
          className="ghost"
          autoFocus
          disabled={busy}
          onClick={() => {
            setKept(true);
            setConfirming(false);
          }}
        >
          Keep helping
        </button>
      </div>
    </div>
  );
}
