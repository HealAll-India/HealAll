"use client";

import { useRef, useState } from "react";

import { Question } from "@/components/ui/ask-first";
import { Avatar } from "@/components/ui/avatar";
import { VerifiedBadge } from "@/components/ui/verified-badge";
import { relativeTime } from "@/lib/format";
import type { CaseHelperDetail } from "@/lib/types/api";

interface Props {
  /** null = failed to load. */
  people: CaseHelperDetail[] | null;
  coordinatorId?: string;
  busy: boolean;
  closed: boolean;
  onAccept: (person: CaseHelperDetail) => Promise<boolean>;
  onDecline: (person: CaseHelperDetail) => Promise<boolean>;
  onRemove: (person: CaseHelperDetail) => Promise<boolean>;
  onAskToChat: (person: CaseHelperDetail) => Promise<boolean>;
  onRetry: () => void;
}

type Answer = "accept" | "decline" | "remove";

const WORDS: Record<Answer, { button: string; question: (name: string) => string; detail: string; confirm: string; keep: string }> = {
  accept: {
    button: "Accept",
    question: (name) => `Let ${name} join this case?`,
    detail: "They will see your exact address and this case's notes.",
    confirm: "Yes, accept",
    keep: "Not now",
  },
  decline: {
    button: "Decline",
    question: (name) => `Say no to ${name}?`,
    detail: "They can't ask again for a week.",
    confirm: "Yes, decline",
    keep: "Not now",
  },
  remove: {
    button: "Remove",
    question: (name) => `Take ${name} off this case?`,
    detail: "They stop seeing your address, unless they checked your request or are a HealAll admin. They can't ask again for a week.",
    confirm: "Take off the case",
    keep: "Keep",
  },
};

/** What accepting shares with someone whose ID isn't verified, while ID checks are on. */
const ACCEPT_WITHOUT_ID = "They will see this case's notes. They see your exact address only once their ID is verified.";

/** One of someone's buttons. */
type Pressed = { who: string; answer: Answer };

/** For the author: who wants to help, to accept or decline, and who already sees their address. */
export function CaseHelpers({ people, coordinatorId, busy, closed, onAccept, onDecline, onRemove, onAskToChat, onRetry }: Props) {
  // Every answer asks first. When one is given its row goes, and the next person's buttons come up right
  // where it was: a second tap there mustn't share the author's address with them.
  const [asking, setAsking] = useState<Pressed | null>(null);
  // The button that the question came from, to get the focus back.
  const [back, setBack] = useState<Pressed | null>(null);
  const [askedToChat, setAskedToChat] = useState<string[]>([]);
  // When a question was last put away: what's below moves up, under a second tap.
  const kept = useRef(0);

  if (people === null) {
    return (
      <div className="notice notice--error" role="alert">
        <p>We couldn&apos;t load who wants to help.</p>
        <button type="button" className="ghost btn-sm" onClick={onRetry}>Try again</button>
      </div>
    );
  }

  const waiting = people.filter((person) => person.status === "pending");
  const helping = people.filter((person) => person.status === "active");

  function button({ member }: CaseHelperDetail, answer: Answer) {
    const word = WORDS[answer];
    return (
      <button
        type="button"
        className={answer === "accept" ? "btn-sm" : "ghost btn-sm"}
        autoFocus={back?.who === member.id && back.answer === answer}
        disabled={busy}
        onClick={() => {
          setBack(null);
          setAsking({ who: member.id, answer });
        }}
        aria-label={`${word.button} ${member.name}`}
      >
        {word.button}
      </button>
    );
  }

  /** The open question about this person, if it's about one of these answers. */
  function question(person: CaseHelperDetail, ...answers: Answer[]) {
    if (asking?.who !== person.member.id || !answers.includes(asking.answer)) return null;
    const word = WORDS[asking.answer];
    const detail = asking.answer === "accept" && person.member.id_verified === false ? ACCEPT_WITHOUT_ID : word.detail;
    // The API ends both, because the coordinator sees the address too.
    const endsCoordinating = asking.answer !== "accept" && person.member.id === coordinatorId;
    const send = { accept: onAccept, decline: onDecline, remove: onRemove }[asking.answer];
    return (
      <Question
        question={word.question(person.member.name)}
        detail={endsCoordinating ? `They stop coordinating this case too. ${detail}` : detail}
        confirm={word.confirm}
        keep={word.keep}
        danger={asking.answer !== "accept"}
        busy={busy}
        onConfirm={async () => {
          if (!(await send(person))) setBack(asking);
          setAsking(null);
        }}
        onKeep={() => {
          kept.current = Date.now();
          setBack(asking);
          setAsking(null);
        }}
      />
    );
  }

  return (
    <>
      {waiting.length > 0 ? (
        <section className="card case-section" aria-labelledby="case-waiting-title">
          <div>
            <h2 id="case-waiting-title" className="case-section__title">Wants to help</h2>
            <p className="case-section__hint">
              {waiting.some(({ member }) => typeof member.id_verified === "boolean")
                ? "Anyone you accept sees this case's notes. They see your exact address only if their ID is verified."
                : "Anyone you accept sees your exact address and this case's notes."}{" "}
              If you&apos;re not sure, ask to chat first.
            </p>
          </div>
          <ul className="case-team">
            {waiting.map((person) => (
              <li key={person.member.id} className="case-team__row case-team__row--answer">
                <Person person={person} detail={`Asked ${relativeTime(person.offered_at).replace("Just now", "just now")}`} />
                {question(person, "accept", "decline") ?? (
                  <div className="case-close__actions">
                    {button(person, "accept")}
                    {button(person, "decline")}
                    {askedToChat.includes(person.member.id) ? null : (
                      <button
                        type="button"
                        className="ghost btn-sm"
                        disabled={busy}
                        onClick={async () => {
                          // The one button here that doesn't ask first.
                          if (Date.now() - kept.current < 500) return;
                          if (await onAskToChat(person)) setAskedToChat((asked) => [...asked, person.member.id]);
                        }}
                        aria-label={`Ask to chat with ${person.member.name}`}
                      >
                        Ask to chat
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {helping.length > 0 ? (
        <section className="card case-section" aria-labelledby="case-helping-title">
          <h2 id="case-helping-title" className="case-section__title">{closed ? "Helped you" : "Helping you"}</h2>
          <ul className="case-team">
            {helping.map((person) => (
              <li key={person.member.id} className="case-team__row case-team__row--answer">
                <Person person={person} detail={person.sees_address === false ? "Can't see your exact address yet" : "Can see your exact address"} />
                {question(person, "remove") ?? button(person, "remove")}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Person({ person: { member }, detail }: { person: CaseHelperDetail; detail: string }) {
  return (
    <>
      <Avatar name={member.name} size="md" />
      <span className="case-team__who">
        <strong>{member.name}</strong>
        <span>{detail}</span>
      </span>
      <VerifiedBadge level={member.verification_level} idVerified={member.id_verified} />
    </>
  );
}
