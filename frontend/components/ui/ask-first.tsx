"use client";

import { type ReactNode, useState } from "react";

interface QuestionProps {
  question: string;
  detail: string;
  confirm: string;
  keep: string;
  /** For a yes that takes something away. */
  danger?: boolean;
  busy: boolean;
  onConfirm: () => void;
  onKeep: () => void;
}

/** Asks before something that can't simply be undone. The text keeps its buttons clear of the one that opened it. */
export function Question({ question, detail, confirm, keep, danger = false, busy, onConfirm, onKeep }: QuestionProps) {
  return (
    <div className="notice notice--warning question" role="group" aria-label={question}>
      <p><strong>{question}</strong> {detail}</p>
      <div className="question__actions">
        <button type="button" className={`btn-sm${danger ? " danger" : ""}`} onClick={onConfirm} disabled={busy}>{confirm}</button>
        <button type="button" className="ghost btn-sm" autoFocus onClick={onKeep} disabled={busy}>{keep}</button>
      </div>
    </div>
  );
}

interface Props extends Omit<QuestionProps, "onKeep" | "onConfirm"> {
  /** Says whether it worked. */
  onConfirm: () => Promise<boolean>;
  /** What the button says. */
  children: ReactNode;
  className?: string;
  label?: string;
}

/** A button that only opens a question, so a stray or double tap changes nothing. */
export function AskFirst({ children, className = "", label, onConfirm, ...asked }: Props) {
  const [asking, setAsking] = useState(false);
  // Changed their mind, or it failed: focus goes back to the button they came from.
  const [back, setBack] = useState(false);

  if (!asking) {
    return (
      <button type="button" className={`ghost ${className}`} aria-label={label} autoFocus={back} disabled={asked.busy} onClick={() => setAsking(true)}>
        {children}
      </button>
    );
  }
  return (
    <Question
      {...asked}
      onConfirm={async () => {
        setBack(!(await onConfirm()));
        setAsking(false);
      }}
      onKeep={() => {
        setBack(true);
        setAsking(false);
      }}
    />
  );
}
