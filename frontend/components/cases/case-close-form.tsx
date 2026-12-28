"use client";

import { FormEvent, useId, useState } from "react";
import { flushSync } from "react-dom";

import type { CasePart } from "@/lib/ui/case-access";

/** The API's own limits (`CloseCaseRequest.closure_remarks`). */
const MIN_LENGTH = 5;
const MAX_LENGTH = 4000;

const OUTCOMES = [
  { value: "resolved",  label: "Help was given",          hint: "The request was met." },
  { value: "withdrawn", label: "No longer needed",        hint: "The person who asked doesn't need this now." },
  { value: "stale",     label: "It went quiet",           hint: "Nothing has happened for a while." },
  { value: "invalid",   label: "Not a genuine request",   hint: "It broke the rules or wasn't real." },
] as const;

export type CaseOutcome = (typeof OUTCOMES)[number]["value"];

/** The outcome in words, or null for one this page doesn't know. */
export function outcomeLabel(value: string): string | null {
  return OUTCOMES.find((o) => o.value === value)?.label ?? null;
}

interface Props {
  part: CasePart;
  /** Staff close at once; everyone else asks a verifier to. */
  closesDirectly: boolean;
  /** Kept by the page, so the words outlive the form when the case changes under it. */
  remarks: string;
  onRemarks: (remarks: string) => void;
  onSubmit: (outcome: CaseOutcome) => Promise<boolean>;
  onCancel: () => void;
}

/** How a case ended, in the closer's words. */
export function CaseCloseForm({ part, closesDirectly, remarks, onRemarks, onSubmit, onCancel }: Props) {
  const remarksId = useId();
  const hintId = useId();
  const [outcome, setOutcome] = useState<CaseOutcome>("resolved");
  const [busy, setBusy] = useState(false);
  const text = remarks.trim();

  // Nobody needs to call their own request fake, unless they're the one who decides.
  const outcomes = part === "author" && !closesDirectly ? OUTCOMES.filter((o) => o.value !== "invalid") : OUTCOMES;
  // What they chose, unless it's no longer offered: they may stop being a verifier while this is open.
  const chosen = outcomes.some((o) => o.value === outcome) ? outcome : outcomes[0].value;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (text.length < MIN_LENGTH || busy) return;
    const from = document.activeElement as HTMLElement | null;
    setBusy(true);
    const ok = await onSubmit(chosen);
    // On success the page swaps this form out.
    if (ok) return;
    flushSync(() => setBusy(false));
    // Turning the controls off took the focus. Back to where they were, to try again.
    if (document.activeElement === document.body) from?.focus();
  }

  return (
    <form className="case-close" onSubmit={submit}>
      {/* Nothing changes while it's sent, so what's here is what went. */}
      <fieldset className="case-close__outcomes" disabled={busy}>
        <legend>How did it end?</legend>
        {outcomes.map((o) => (
          <label key={o.value} className="case-close__outcome">
            <input
              type="radio"
              name="outcome"
              value={o.value}
              // Only as the form opens, in place of the button that had the focus.
              autoFocus={chosen === o.value}
              checked={chosen === o.value}
              onChange={() => setOutcome(o.value)}
            />
            <span>
              {o.label}
              <small>{o.hint}</small>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="case-close__remarks">
        <label htmlFor={remarksId}>What happened?</label>
        <textarea
          id={remarksId}
          rows={3}
          maxLength={MAX_LENGTH}
          value={remarks}
          readOnly={busy}
          aria-describedby={hintId}
          onChange={(e) => onRemarks(e.target.value)}
        />
        <p id={hintId} className="case-section__hint">
          A sentence is enough, at least {MIN_LENGTH} characters.{" "}
          {closesDirectly ? "The case closes straight away." : "A verifier reads this before the case closes."}
        </p>
      </div>

      <div className="case-close__actions">
        <button type="submit" disabled={text.length < MIN_LENGTH || busy}>
          {busy ? "Sending…" : closesDirectly ? "Close case" : "Ask to close"}
        </button>
        <button type="button" className="ghost" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
