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

/**
 * Cloudflare Turnstile. Usually passes by itself; sometimes asks for a tick.
 * `onToken` gets the token, or null when it expires or fails. Each token works
 * once: give the component a new `key` after a refused sign-up.
 */
export function BotCheck({ siteKey, onToken }: { siteKey: string; onToken: (token: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const tell = useRef(onToken);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    tell.current = onToken;
  });

  useEffect(() => {
    let active = true;
    let widget: string | null = null;
    loadTurnstile()
      .then((turnstile) => {
        if (!active || !box.current) return;
        widget = turnstile.render(box.current, {
          sitekey: siteKey,
          action: "signup",
          size: "flexible",
          theme: "light",
          callback: (token: string) => {
            setFailed(false);
            tell.current(token);
          },
          "expired-callback": () => tell.current(null),
          "error-callback": () => {
            setFailed(true);
            tell.current(null);
            return true;
          },
        });
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (widget !== null) window.turnstile?.remove(widget);
    };
  }, [siteKey]);

  return (
    <div className="bot-check">
      <div ref={box} />
      {failed ? (
        <p className="auth-hint" role="status">
          We couldn&apos;t load the check that you&apos;re a person. Check your connection or ad blocker, then reload the page.
        </p>
      ) : null}
    </div>
  );
}
