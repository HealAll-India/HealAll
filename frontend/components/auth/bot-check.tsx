"use client";

import { useEffect, useRef, useState } from "react";

const SCRIPT_ID = "cf-turnstile";
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface Turnstile {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
}

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

/** How long the check may stay unfinished before we say so and offer another go. */
export const SLOW_MS = 15_000;

/** What to tell the person: nothing, that the check didn't load, or to tick its box. */
type Notice = null | "stuck" | "tick";

let loading: Promise<Turnstile> | null = null;

function loadTurnstile(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("no turnstile")));
    script.onerror = () => {
      script.remove();
      loading = null; // Let the next try load it again.
      reject(new Error("blocked"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** Drops a script that never arrived, so the next try asks for it afresh. */
function forgetStuckScript() {
  if (window.turnstile) return;
  document.getElementById(SCRIPT_ID)?.remove();
  loading = null;
}

/**
 * Cloudflare Turnstile. Usually passes by itself; sometimes asks for a tick.
 * `onToken` gets the token, or null when it expires or fails. Each token works
 * once: give the component a new `key` after a refused sign-up.
 *
 * If it fails, takes too long or waits for a tick, it says so, with a button that
 * starts only the check again. A slow check goes on meanwhile, and the message goes if it passes.
 */
export function BotCheck({ siteKey, onToken }: { siteKey: string; onToken: (token: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const tell = useRef(onToken);
  const [notice, setNotice] = useState<Notice>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    tell.current = onToken;
  });

  useEffect(() => {
    let active = true;
    let passed = false;
    let widget: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopWaiting = () => clearTimeout(timer);
    const startWaiting = (then: Notice = "stuck") => {
      stopWaiting();
      if (passed) return;
      timer = setTimeout(() => setNotice(then), SLOW_MS);
    };
    const fail = () => {
      if (!active) return;
      stopWaiting();
      setNotice("stuck");
      tell.current(null);
    };

    startWaiting();
    loadTurnstile()
      .then((turnstile) => {
        if (!active || !box.current) return;
        widget = turnstile.render(box.current, {
          sitekey: siteKey,
          action: "signup",
          size: "flexible",
          theme: "light",
          callback: (token: string) => {
            passed = true;
            stopWaiting();
            setNotice(null);
            tell.current(token);
          },
          // It gets a new token by itself.
          "expired-callback": () => {
            passed = false;
            tell.current(null);
            startWaiting();
          },
          "error-callback": () => {
            fail();
            return true;
          },
          "timeout-callback": fail,
          "unsupported-callback": fail,
          // It shows a box to tick and waits for the person. Some browsers leave that box blank.
          "before-interactive-callback": () => {
            setNotice(null);
            startWaiting("tick");
          },
          "after-interactive-callback": () => startWaiting(),
        });
      })
      .catch(fail);
    return () => {
      active = false;
      stopWaiting();
      if (widget !== null) window.turnstile?.remove(widget);
    };
  }, [siteKey, round]);

  function tryAgain() {
    forgetStuckScript();
    setNotice(null);
    setRound((n) => n + 1);
  }

  return (
    <div className="bot-check">
      <div ref={box} />
      <div role="status">
        {notice ? (
          <p className="auth-hint bot-check__stuck">
            {notice === "tick"
              ? "Tick the box above to show that you're a person. No box there? Turn off"
              : "The check that you're a person didn't load. Turn off"} any ad blocker or VPN, then{" "}
            <button type="button" className="auth-link" onClick={tryAgain}>try the check again</button>. What you typed stays here.
            Still stuck? Try another browser.
          </p>
        ) : null}
      </div>
    </div>
  );
}
