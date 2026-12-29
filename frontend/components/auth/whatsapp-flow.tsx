"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert, Loader2 } from "lucide-react";

import { WhatsAppIcon } from "@/components/community/whatsapp-icon";
import { ApiError } from "@/lib/api/client";
import { getWhatsAppState, linkWhatsApp, signInWithWhatsApp, startWhatsApp } from "@/lib/api/whatsapp";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import { PROVEN_MS, useWhatsAppStore } from "@/lib/stores/whatsapp-store";

/** Look often at first, as most messages arrive in seconds, then slow down. */
const QUICK_LOOKS = 20;
const QUICK_MS = 3_000;
const SLOW_MS = 8_000;

const PROBLEMS: Record<string, string> = {
  changed: "The message arrived, but its words were changed. Please send it again exactly as it is.",
  forwarded: "That message was forwarded. Please send it from the button here instead.",
  too_many: "This WhatsApp has been used too many times in the last hour. Please use Google or your email, or try later.",
};

type Step = "message" | "expired" | "new" | "hidden" | "linked" | "stopped";

function errorText(err: unknown): string {
  return err instanceof ApiError ? err.message : "Something went wrong. Please try again.";
}

/**
 * Sign in, join, or link WhatsApp by sending HealAll one message. HealAll never
 * sends one back: this page asks the server whether the message has arrived.
 */
export function WhatsAppFlow() {
  const router = useRouter();
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  const member = useAuthStore((s) => s.user);
  const setSession = useAuthStore((s) => s.setSession);
  const message = useWhatsAppStore((s) => s.message);
  const setMessage = useWhatsAppStore((s) => s.setMessage);
  const setProven = useWhatsAppStore((s) => s.setProven);

  const userId = member?.id ?? null;
  const [step, setStep] = useState<Step>("message");
  const [problem, setProblem] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const starting = useRef(false);
  const looking = useRef(false);
  /** Signing in changes who is signed in here; that must not start a new message. */
  const finished = useRef(false);

  const begin = useCallback(async () => {
    if (starting.current) return;
    starting.current = true;
    setStep("message");
    setProblem(null);
    setMessage(null);
    try {
      const started = await startWhatsApp(token ?? undefined);
      setMessage({
        text: started.text,
        link: started.link,
        until: Date.now() + started.expires_in * 1000,
        userId,
        opened: false,
      });
    } catch (err) {
      setProblem(errorText(err));
      setStep("stopped");
    } finally {
      starting.current = false;
    }
  }, [setMessage, token, userId]);

  const usable = message !== null && message.userId === userId;

  // Get a message to send, unless this tab already has one (the phone may have
  // dropped the page while WhatsApp was open).
  useEffect(() => {
    if (!hydrated || finished.current || step !== "message") return;
    if (usable && message.until > Date.now()) return;
    void begin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, usable]);

  const finish = useCallback(async () => {
    finished.current = true;
    setProblem(null);
    try {
      if (token) {
        await linkWhatsApp(token);
        setStep("linked");
      } else {
        const answer = await signInWithWhatsApp();
        if (answer.result === "signed_in") {
          setSession(answer.session.access_token, answer.session.user);
          router.push("/feed");
        } else if (answer.result === "no_account") {
          setPhone(answer.phone);
          setProven({ phone: answer.phone, until: Date.now() + PROVEN_MS });
          setStep("new");
        } else {
          setStep("hidden");
        }
      }
      setMessage(null);
    } catch (err) {
      setProblem(errorText(err));
      setStep("stopped");
      setMessage(null);
    }
  }, [router, setMessage, setProven, setSession, token]);

  const look = useCallback(async () => {
    if (looking.current || finished.current) return;
    looking.current = true;
    try {
      const { state } = await getWhatsAppState();
      if (state === "proven") {
        await finish();
      } else if (state === "expired") {
        setMessage(null);
        setProblem(null);
        finished.current = true;
        setStep("expired");
      } else {
        setProblem(PROBLEMS[state] ?? null);
      }
    } catch {
      // Offline for a moment, often on the way back from WhatsApp. It looks again.
    } finally {
      looking.current = false;
    }
  }, [finish, setMessage]);

  const opened = usable && message.opened;
  useEffect(() => {
    if (!hydrated || !opened || step !== "message") return;
    let timer: ReturnType<typeof setTimeout>;
    let looks = 0;
    let live = true;
    async function tick() {
      clearTimeout(timer);
      if (document.visibilityState === "visible") {
        looks += 1;
        await look();
      }
      if (live) timer = setTimeout(tick, looks < QUICK_LOOKS ? QUICK_MS : SLOW_MS);
    }
    function onReturn() {
      if (document.visibilityState === "visible") void tick();
    }
    void tick();
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [hydrated, look, opened, step]);

  function again() {
    finished.current = false;
    void begin();
  }

  const linking = Boolean(token);
  const otherWays = linking ? (
    <Link href="/profile" className="btn-ghost btn-block">Back to your profile</Link>
  ) : (
    <>
      <Link href="/login" className="btn-ghost btn-block">Sign in with Google or email</Link>
      <Link href="/signup" className="btn-ghost btn-block">Join with Google or email</Link>
    </>
  );

  return (
    <main className="auth-page">
      <div className="auth-card">
        <Link href="/" className="auth-brand">
          <Image src="/heart-mark.png" alt="" width={36} height={36} />
          HealAll
        </Link>

        {step === "message" ? (
          <>
            <h1 className="auth-title">{linking ? "Set up WhatsApp" : "Continue with WhatsApp"}</h1>
            <p className="auth-subtitle">Send us this message, then come back here. It&apos;s free, and we won&apos;t message you back.</p>
            {usable ? (
              <>
                <blockquote className="wa-message">{message.text}</blockquote>
                <a
                  href={message.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary btn-lg btn-block wa-button"
                  onClick={() => setMessage({ ...message, opened: true })}
                >
                  {opened ? "Open WhatsApp again" : "Open WhatsApp"}
                </a>
                <p className="auth-hint">
                  WhatsApp opens with the message typed in. Press send and change nothing. WhatsApp shares your number with
                  HealAll when you send it.
                </p>
              </>
            ) : (
              <p className="wa-waiting" role="status"><Loader2 size={18} className="spin" aria-hidden="true" /> Getting your message ready…</p>
            )}
            {opened && !problem ? (
              <p className="wa-waiting" role="status"><Loader2 size={18} className="spin" aria-hidden="true" /> Waiting for your message…</p>
            ) : null}
          </>
        ) : null}

        {step === "expired" ? (
          <>
            <h1 className="auth-title">That message ran out of time</h1>
            <p className="auth-subtitle">Each one works for 10 minutes and only once.</p>
            <button type="button" className="btn-block" onClick={again}>Get a new message</button>
          </>
        ) : null}

        {step === "new" ? (
          <>
            <h1 className="auth-title">Your number is confirmed</h1>
            <p className="auth-subtitle">
              No HealAll account uses WhatsApp on <strong>{phone}</strong> yet. Which one are you?
            </p>
            <Link href="/signup" className="btn-primary btn-lg btn-block">I&apos;m new, join HealAll</Link>
            <Link href="/login" className="btn-ghost btn-block">I already have an account</Link>
            <p className="auth-hint">
              Have an account? Sign in once with Google or email, so we know it&apos;s yours. After that, WhatsApp is enough.
            </p>
          </>
        ) : null}

        {step === "hidden" ? (
          <>
            <h1 className="auth-title">We couldn&apos;t see your number</h1>
            <p className="auth-subtitle">
              Your message arrived, but WhatsApp hides your number because you use a username. That&apos;s fine. Please use one
              of these instead.
            </p>
            {otherWays}
          </>
        ) : null}

        {step === "linked" ? (
          <>
            <h1 className="auth-title">WhatsApp is set up</h1>
            <p className="auth-subtitle">Next time, choose Continue with WhatsApp to sign in.</p>
            <Link href="/profile" className="btn-primary btn-block">Back to your profile</Link>
          </>
        ) : null}

        {problem ? (
          <div className="notice notice--error" role="alert">
            <CircleAlert size={18} aria-hidden="true" />
            <p>{problem}</p>
          </div>
        ) : null}

        {step === "stopped" ? (
          <>
            <button type="button" className="btn-block" onClick={again}>Try again</button>
            {otherWays}
          </>
        ) : null}

        {step === "message" || step === "expired" ? (
          <p className="auth-footer">
            {linking ? <Link href="/profile">Back to your profile</Link> : <Link href="/login">Use Google or email instead</Link>}
          </p>
        ) : null}
        <p className="wa-small"><WhatsAppIcon size={14} /> HealAll isn&apos;t run or endorsed by WhatsApp.</p>
      </div>
    </main>
  );
}
