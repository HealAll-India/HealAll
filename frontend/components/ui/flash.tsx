"use client";

import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck, X } from "lucide-react";

interface Props {
  success: string | null;
  error: string | null;
}

const HIDE_AFTER_MS = 4000;

/**
 * A short result message that stays in view wherever the member scrolled to:
 * above the tab bar on phones, top right on wide screens. Success fades
 * after a few seconds; an error stays until closed or replaced.
 */
export function Flash({ success, error }: Props) {
  const text = error ?? success;
  if (!text) return null;
  // A new message remounts the toast, so a closed or faded one can show again.
  return <FlashToast key={`${error ? "e" : "s"}:${text}`} text={text} isError={Boolean(error)} />;
}

function FlashToast({ text, isError }: { text: string; isError: boolean }) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (isError) return;
    const t = setTimeout(() => setHidden(true), HIDE_AFTER_MS);
    return () => clearTimeout(t);
  }, [isError]);

  if (hidden) return null;
  return (
    <div className="flash-host">
      <div className={`flash${isError ? " flash--error" : ""}`} role={isError ? "alert" : "status"}>
        {isError ? <CircleAlert size={20} aria-hidden="true" /> : <CircleCheck size={20} aria-hidden="true" />}
        <span className="flash__text">{text}</span>
        <button type="button" className="icon-btn flash__close" onClick={() => setHidden(true)} aria-label="Close message">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
