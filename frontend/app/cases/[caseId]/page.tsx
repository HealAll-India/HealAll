"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useParams } from "next/navigation";
import { ArrowUpRight, CalendarDays, ChevronLeft, CircleAlert, CircleCheck, Clock, HandHelping, Lock, MapPin } from "lucide-react";

import { CaseCloseForm, outcomeLabel, type CaseOutcome } from "@/components/cases/case-close-form";
import { CaseNotes } from "@/components/cases/case-notes";
import { CaseStatusBadge } from "@/components/cases/case-status-badge";
import { CaseTeam } from "@/components/cases/case-team";
import { UnsentWords } from "@/components/cases/unsent-words";
import { AuthRequired } from "@/components/ui/auth-required";
import { EmptyState } from "@/components/ui/empty-state";
import { Flash } from "@/components/ui/flash";
import { CategoryBadge, UrgencyBadge } from "@/components/ui/post-badges";
import { ListSkeleton } from "@/components/ui/skeleton";
import { addCaseNote, closeCase, getCase, listCaseNotes, offerHelp, reopenCase, withdrawHelp } from "@/lib/api/cases";
import { ApiError } from "@/lib/api/client";
import { dayLabel } from "@/lib/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { CaseNoteResponse, CaseResponse, UserInfo } from "@/lib/types/api";
import { caseAccess, type CaseAccess } from "@/lib/ui/case-access";

export default function CaseDetailPage() {
  const { caseId } = useParams<{ caseId: string }>();
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);

  if (!hydrated) return null;
  if (!token || !user) return <AuthRequired />;

  return (
    <main className="page case-page">
      <Link href="/cases" className="pd-back-link">
        <ChevronLeft size={18} aria-hidden="true" /> Cases
      </Link>
      {/* Keyed, so another case or another account never shows this one's state. */}
      <CaseView key={`${user.id}/${caseId}`} caseId={caseId} token={token} viewer={user} />
    </main>
  );
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

/** Focuses what just appeared. Kept outside, so that a re-render doesn't call it again and take the focus back. */
function focusOnce(el: HTMLElement | null) {
  el?.focus();
}

function CaseView({ caseId, token, viewer }: { caseId: string; token: string; viewer: UserInfo }) {
  const [item, setItem] = useState<CaseResponse | null>(null);
  // undefined = still loading, null = failed to load, [] = none yet.
  const [notes, setNotes] = useState<CaseNoteResponse[] | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  // 403 (not on this case) and 404 (gone): trying again can't help.
  const [noAccess, setNoAccess] = useState(false);
  // How many changes are on their way: a note can be sent along with another one.
  const [running, setRunning] = useState(0);
  const busy = running > 0;
  // The state of the case that the close form was opened on, while it's open.
  const [closingOn, setClosingOn] = useState<string | null>(null);
  const [remarks, setRemarks] = useState("");
  const [note, setNote] = useState("");
  // What was in close forms that went away because the case changed.
  const [unsent, setUnsent] = useState<string[]>([]);
  const [left, setLeft] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [result, setResult] = useState<{ success: string | null; error: string | null }>({ success: null, error: null });

  // Count loads, so that a slow old one can't overwrite a newer one.
  const latestDetail = useRef(0);
  const latestNotes = useRef(0);
  const closeButton = useRef<HTMLButtonElement>(null);

  const loadDetail = useCallback(async () => {
    const mine = ++latestDetail.current;
    try {
      const detail = await getCase(token, caseId);
      if (mine !== latestDetail.current) return;
      setLoadError(null);
      setNoAccess(false);
      setItem(detail);
    } catch (err) {
      if (mine !== latestDetail.current) return;
      if (err instanceof ApiError && [403, 404].includes(err.status)) setNoAccess(true);
      setLoadError(errorText(err, "We couldn't load this case."));
    }
  }, [token, caseId]);

  const loadNotes = useCallback(async () => {
    const mine = ++latestNotes.current;
    // Trying again after a failure is loading, not failed. Notes on screen stay there, unless this
    // person may no longer read them.
    setNotes((prev) => prev ?? undefined);
    let list: CaseNoteResponse[] | null = null;
    let refused = false;
    try {
      list = await listCaseNotes(token, caseId);
    } catch (err) {
      refused = err instanceof ApiError && [403, 404].includes(err.status);
    }
    if (mine === latestNotes.current) setNotes((prev) => list ?? (refused ? null : prev ?? null));
  }, [token, caseId]);

  /** Reads both again, but only waits for the case: slow notes mustn't hold it up. */
  const load = useCallback(() => {
    void loadNotes();
    return loadDetail();
  }, [loadDetail, loadNotes]);

  useEffect(() => {
    void load();
  }, [load]);

  async function retry() {
    setRetrying(true);
    await Promise.all([loadDetail(), loadNotes()]);
    setRetrying(false);
  }

  /** Runs one change. It calls `say` once saved, before the case is read again: that may take a while. */
  async function act(change: () => Promise<void>, failure: string): Promise<boolean> {
    setRunning((n) => n + 1);
    setResult({ success: null, error: null });
    try {
      await change();
      return true;
    } catch (err) {
      setResult({ success: null, error: errorText(err, failure) });
      // Refused, not failed: the case has changed since this page read it.
      if (err instanceof ApiError && [403, 404, 409].includes(err.status)) await load();
      return false;
    } finally {
      setRunning((n) => n - 1);
    }
  }

  const say = (success: string) => setResult({ success, error: null });

  if (noAccess) {
    return (
      <>
        {left ? (
          // Focused, so a screen reader says what happened: the button they pressed is gone.
          <div tabIndex={-1} ref={focusOnce}>
            <EmptyState
              Icon={HandHelping}
              title="You've stopped helping on this case"
              action={<Link href="/feed" className="btn-secondary">Browse open requests</Link>}
            >
              Thank you for the time you gave it.
            </EmptyState>
          </div>
        ) : (
          <EmptyState
            Icon={Lock}
            title="You can't open this case"
            action={<Link href="/cases" className="btn-secondary">See your cases</Link>}
          >
            Cases are private. You may have left this one, or the request was removed.
          </EmptyState>
        )}
        {/* The forms went with the case, but not what was in them. */}
        <UnsentWords words={[...new Set([...unsent, remarks.trim(), note.trim()])].filter(Boolean)} />
      </>
    );
  }

  const loadNotice = loadError ? (
    <div className="notice notice--error" role="alert">
      <CircleAlert size={18} aria-hidden="true" />
      <p>{loadError}</p>
      <button type="button" className="ghost btn-sm" onClick={() => void retry()} disabled={retrying}>
        {retrying ? "Trying…" : "Try again"}
      </button>
    </div>
  ) : null;

  if (!item) return loadNotice ?? <ListSkeleton count={2} label="Loading case" />;

  const access = caseAccess(item, viewer);
  // The request to close shown here, if any. Staff can't decide past one that came in since.
  const askedAt = item.status === "closure_requested" ? item.closure_requested_at : null;
  // What someone wrote to close the case is about the case as they saw it. If that changes, the form
  // goes, so an answer to one request to close can't be sent as the answer to another.
  const caseState = `${item.status} ${askedAt ?? ""}`;
  const closing = access.canClose && closingOn === caseState;
  if (closingOn !== null && !closing) {
    // For good, so the form can't come back by itself. The words stay, in case they're still needed.
    setClosingOn(null);
    setRemarks("");
    const words = remarks.trim();
    // After a lost reply, what they wrote may be the very reason shown.
    const arrived = item.closure_requested_by === viewer.id && words === item.closure_request?.remarks;
    if (words && !arrived) setUnsent([...unsent.filter((w) => w !== words), words]);
  }

  function stopClosing() {
    setClosingOn(null);
    setRemarks("");
  }

  const discard = (words: string) => setUnsent((prev) => prev.filter((w) => w !== words));

  const offer = () =>
    act(
      async () => {
        await offerHelp(token, caseId);
        say("You're on this case now.");
        setLeft(false);
        await load();
      },
      "We couldn't add you to this case. Try again.",
    );

  const leave = () =>
    act(
      async () => {
        await withdrawHelp(token, caseId, viewer.id);
        say("You've stopped helping on this case.");
        setLeft(true);
        // Most helpers can't open the case after this. Admins, say, still can.
        await load();
      },
      "We couldn't take you off this case. Try again.",
    );

  const reopen = () =>
    act(
      async () => {
        setItem(await reopenCase(token, caseId, askedAt));
        say(item.status === "closed" ? "The case is open again." : "The case stays open.");
        await load();
      },
      "We couldn't reopen this case. Try again.",
    );

  const close = (outcome: CaseOutcome) =>
    act(
      async () => {
        const words = remarks.trim();
        const { confirmed_by } = await closeCase(token, caseId, {
          closure_remarks: words,
          resolution_type: outcome,
          impact_consent: false,
          closure_requested_at: askedAt,
        });
        // Going by the answer: their role may have changed since they signed in.
        say(confirmed_by ? "The case is closed." : "Sent. A verifier will confirm it.");
        stopClosing();
        discard(words);
        await load();
      },
      "We couldn't close this case. Try again.",
    );

  const addNote = (body: string) =>
    act(
      async () => {
        const note = await addCaseNote(token, caseId, { body });
        say("Note added.");
        // The API lists notes newest first.
        setNotes((prev) => prev && [note, ...prev.filter((n) => n.id !== note.id)]);
        // Brings the notes back after a failed load, and replaces one still on its way.
        // Not awaited: the note is saved, so the form needn't wait.
        void load();
      },
      "We couldn't add your note. Try again.",
    );

  return (
    <>
      {/* A refresh that failed after a change: what's below may be out of date. */}
      {loadNotice}

      <section className="card case-head">
        <div className="case-card__top">
          <CaseStatusBadge status={item.status} />
          {item.status !== "closed" ? <UrgencyBadge urgency={item.post.urgency} /> : null}
          <CategoryBadge category={item.post.category} />
        </div>
        <h1 className="pd-title">{item.post.title}</h1>
        <div className="meta-row">
          <span className="meta-row__item"><MapPin size={16} aria-hidden="true" />{item.post.city}</span>
          <span className="meta-row__item">
            <CalendarDays size={16} aria-hidden="true" />
            Opened <time dateTime={item.created_at}>{dayLabel(item.created_at)}</time>
          </span>
          {item.closed_at ? (
            <span className="meta-row__item">
              <CircleCheck size={16} aria-hidden="true" />
              Closed <time dateTime={item.closed_at}>{dayLabel(item.closed_at)}</time>
            </span>
          ) : null}
        </div>
        <Link href={`/posts/${item.post.id}`} className="case-head__link">
          Read the full request <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      </section>

      <CaseClosure item={item} viewerId={viewer.id} access={access} busy={busy} onReopen={reopen} />

      <CaseTeam item={item} access={access} busy={busy} onOffer={offer} onLeave={leave} />

      <CaseNotes notes={notes} body={note} onBody={setNote} onAdd={addNote} onRetry={() => void retry()} retrying={retrying} />

      <UnsentWords
        words={unsent}
        onDiscard={(words) => {
          discard(words);
          // The button goes with the focus on it, and the next one along may discard other words.
          document.getElementById("case-notes-title")?.focus({ preventScroll: true });
        }}
      />

      {closing ? (
        <section className="card case-section" aria-labelledby="case-close-title">
          <h2 id="case-close-title" className="case-section__title">
            {access.closesDirectly ? "Close this case" : "Ask to close this case"}
          </h2>
          <CaseCloseForm
            part={access.part}
            closesDirectly={access.closesDirectly}
            remarks={remarks}
            onRemarks={setRemarks}
            onSubmit={close}
            onCancel={() => {
              // The form goes with the focus in it. Back to the button that opened it.
              flushSync(stopClosing);
              closeButton.current?.focus();
            }}
          />
        </section>
      ) : access.canClose ? (
        <button type="button" ref={closeButton} className="ghost case-page__close" disabled={busy} onClick={() => setClosingOn(caseState)}>
          <CircleCheck size={18} aria-hidden="true" />
          {access.closesDirectly ? "Close this case" : "Ask to close this case"}
        </button>
      ) : null}

      <Flash success={result.success} error={result.error} />
    </>
  );
}

interface ClosureProps {
  item: CaseResponse;
  viewerId: string;
  access: CaseAccess;
  busy: boolean;
  onReopen: () => void;
}

/** Says where closing stands: asked for (and by whom), or done. Nothing while the case is open. */
function CaseClosure({ item, viewerId, access: { canClose, canReopen }, busy, onReopen }: ClosureProps) {
  if (item.status === "closed") {
    return (
      <section className="notice notice--success case-closure">
        <CircleCheck size={20} aria-hidden="true" />
        <p>
          <strong>This case is closed.</strong> Thank you to everyone who helped.
        </p>
        {canReopen ? <button type="button" className="ghost btn-sm" onClick={onReopen} disabled={busy}>Reopen</button> : null}
      </section>
    );
  }
  if (item.status !== "closure_requested") return null;

  const reason = item.closure_request;
  const outcome = reason ? outcomeLabel(reason.resolution_type) : null;
  const by = item.closure_requested_by;
  const who =
    by === viewerId
      ? "You asked"
      : by === item.post.author_id
        ? "The person who asked for help wants"
        : by && by === item.owner?.id
          ? `${item.owner.name} asked`
          : "Someone on the case asked";

  return (
    <section className="notice notice--warning case-closure">
      <Clock size={20} aria-hidden="true" />
      <p>
        <strong>{who} to close this case.</strong>{" "}
        {canReopen ? "Close it below, or keep it open." : canClose ? "You can close it below." : "It stays open until a verifier confirms."}
      </p>
      {reason ? (
        <blockquote className="case-closure__reason">
          {outcome ? <strong>{outcome}</strong> : null}
          {reason.remarks}
        </blockquote>
      ) : canClose ? (
        <p className="case-closure__gone">We can&apos;t show their reason. Check with the people on this case before you close it.</p>
      ) : null}
      {canReopen ? <button type="button" className="ghost btn-sm" onClick={onReopen} disabled={busy}>Keep it open</button> : null}
    </section>
  );
}
