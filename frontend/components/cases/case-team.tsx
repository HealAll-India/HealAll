"use client";

import Link from "next/link";
import { HandHelping, ShieldCheck, Users } from "lucide-react";

import { AskFirst } from "@/components/ui/ask-first";
import { Avatar } from "@/components/ui/avatar";
import { VerifiedBadge } from "@/components/ui/verified-badge";
import { dayAndTime, plural } from "@/lib/format";
import type { CaseOwnerInfo, CaseResponse } from "@/lib/types/api";
import type { CaseAccess } from "@/lib/ui/case-access";

interface Props {
  item: CaseResponse;
  access: CaseAccess;
  busy: boolean;
  onOffer: () => void;
  onTakeBack: () => Promise<boolean>;
  onLeave: () => Promise<boolean>;
  /** Takes the coordinator off the case. The author only. */
  onEndCoordinating: (coordinator: CaseOwnerInfo) => Promise<boolean>;
}

const YOUR_PART: Record<CaseAccess["part"], string> = {
  author: "This is your request.",
  coordinator: "You're coordinating this case.",
  helper: "You're helping on this case.",
  staff: "You can see this case because of your HealAll role.",
  checker: "You can see this case because you checked the request.",
};

/** Who is on the case, the viewer's own part in it, and asking to join or leaving. */
export function CaseTeam({ item, access, busy, onOffer, onTakeBack, onLeave, onEndCoordinating }: Props) {
  const { owner } = item;
  const none = item.status === "closed" ? "No helpers" : "No helpers yet";
  // An API that's a version behind doesn't say how many people are waiting, and refuses this.
  const mayEndCoordinating = access.part === "author" && owner?.id !== item.post.author_id && item.waiting_count !== undefined;
  const helpers = item.helper_count > 0 ? plural(item.helper_count, "helper") : none;

  return (
    <section className="card case-section" aria-labelledby="case-team-title">
      <h2 id="case-team-title" className="case-section__title">People</h2>

      <ul className="case-team">
        {owner ? (
          <li className="case-team__row case-team__row--answer">
            <Avatar name={owner.name} size="md" />
            <span className="case-team__who">
              <strong>{owner.name}</strong>
              <span>Coordinator</span>
            </span>
            <VerifiedBadge level={owner.verification_level} />
            {mayEndCoordinating ? (
              <AskFirst
                // If someone else takes over while the question is open, it closes: it wasn't about them.
                key={owner.id}
                className="btn-sm"
                label={`Remove ${owner.name} as coordinator`}
                question={`Remove ${owner.name} as coordinator?`}
                detail="They stop seeing your address, unless they're also a helper, checked your request or are a HealAll admin."
                confirm="Yes, remove"
                keep="Keep"
                danger
                busy={busy}
                onConfirm={() => onEndCoordinating(owner)}
              >
                Remove
              </AskFirst>
            ) : null}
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

      {item.viewer_needs_id && item.status !== "closed" ? (
        <>
          <p className="case-section__hint">
            You see the exact address once your ID is verified, to keep home visits safer. You can help without a visit meanwhile.
          </p>
          <Link href="/verify-id" className="btn-secondary case-section__action">
            <ShieldCheck size={18} aria-hidden="true" /> Verify your ID
          </Link>
        </>
      ) : null}

      {access.canOffer ? (
        <button type="button" className="case-section__action" onClick={onOffer} disabled={busy}>
          <HandHelping size={18} aria-hidden="true" /> Ask to join as a helper
        </button>
      ) : null}

      {access.askAgainAt ? (
        <p className="case-section__hint">
          You asked to join as a helper, but you&apos;re not one on this case now. You can ask again from {dayAndTime(access.askAgainAt)}.
        </p>
      ) : null}

      {access.isWaiting ? (
        <>
          <p className="case-section__hint">You asked to join as a helper. The person who asked for help decides.</p>
          <AskFirst
            className="case-section__action"
            question="Take back your request?"
            detail="You can ask again whenever you like."
            confirm="Take it back"
            keep="Keep it"
            danger
            busy={busy}
            onConfirm={onTakeBack}
          >
            Take back your request
          </AskFirst>
        </>
      ) : null}

      {access.canLeave ? (
        <AskFirst
          className="case-section__action"
          question="Stop helping on this case?"
          detail="You won't see its notes any more, unless you're also on it in another role."
          confirm="Stop helping"
          keep="Keep helping"
          danger
          busy={busy}
          onConfirm={onLeave}
        >
          Stop helping
        </AskFirst>
      ) : null}
    </section>
  );
}
