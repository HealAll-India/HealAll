"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Shield, ShieldCheck } from "lucide-react";

const LEVELS: Record<number, { label: string; detail: string }> = {
  1: {
    label: "Verified",
    detail: "Their email address was confirmed. We don't check phone numbers.",
  },
  2: {
    label: "ID verified",
    detail: "A government ID was checked, and its name matches this account.",
  },
};

/** While ID checks are on: says what wasn't checked, not that something is wrong. */
const ID_NOT_CHECKED = {
  label: "ID not checked",
  detail: "They haven't verified an ID on HealAll. Nobody needs one to ask for help.",
};

/**
 * Trust badge that explains itself: tapping it says exactly what was
 * checked. Renders nothing for unverified (L0) members, unless `idVerified`
 * (from the API, on requests and offers to help) says that ID checks are on.
 */
export function VerifiedBadge({ level, idVerified }: { level: number; idVerified?: boolean | null }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const popId = useId();
  const plain = idVerified === false;
  const info = plain ? ID_NOT_CHECKED : LEVELS[Math.min(level, 2)];
  const Icon = plain ? Shield : ShieldCheck;

  useEffect(() => {
    if (!open) return;
    function onPointer(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!info) return null;

  return (
    <span className="verified" ref={rootRef}>
      <button
        type="button"
        className={plain ? "verified__btn verified__btn--plain" : "verified__btn"}
        aria-expanded={open}
        aria-controls={popId}
        onClick={(e) => {
          // Badges often sit inside clickable cards — don't trigger them.
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <Icon size={14} strokeWidth={2} aria-hidden="true" />
        {info.label}
      </button>
      {open ? (
        <span id={popId} role="note" className="verified__pop">
          <strong>{info.label}</strong>
          {info.detail}
        </span>
      ) : null}
    </span>
  );
}
