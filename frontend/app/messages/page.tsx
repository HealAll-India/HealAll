"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CircleAlert, MessageCircle } from "lucide-react";

import { MESSAGE_REQUESTS_CHANGED } from "@/components/layout/use-request-count";
import { ConversationRow } from "@/components/messages/conversation-row";
import { RequestRow } from "@/components/messages/request-row";
import { AuthRequired } from "@/components/ui/auth-required";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/client";
import { acceptConsent, declineConsent, listConversations, listIncomingRequests } from "@/lib/api/messages";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { ConversationResponse, IncomingRequest } from "@/lib/types/api";

export default function MessagesPage() {
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  const myId = useAuthStore((s) => s.user?.id ?? "");
  const router = useRouter();

  // null while loading; the API's list (most recent activity first) once loaded.
  const [conversations, setConversations] = useState<ConversationResponse[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Pending requests to talk. A failed load hides the section rather than the inbox.
  const [requests, setRequests] = useState<IncomingRequest[]>([]);
  const [requestError, setRequestError] = useState<string | null>(null);

  const fetchConversations = useCallback(() => {
    if (!token) return;
    listConversations(token)
      .then(setConversations)
      .catch((err) => setError(err instanceof ApiError ? err.message : "We couldn't load your conversations."));
    listIncomingRequests(token)
      .then(setRequests)
      .catch(() => setRequests([]));
  }, [token]);

  function dropRequest(id: string) {
    setRequests((prev) => prev.filter((r) => r.id !== id));
    window.dispatchEvent(new Event(MESSAGE_REQUESTS_CHANGED));
  }

  async function accept(request: IncomingRequest) {
    if (!token) return;
    setRequestError(null);
    try {
      const conversation = await acceptConsent(token, request.id);
      dropRequest(request.id);
      router.push(`/messages/${conversation.id}`);
    } catch (err) {
      setRequestError(err instanceof ApiError ? err.message : "We couldn't accept that request. Try again.");
    }
  }

  async function decline(request: IncomingRequest) {
    if (!token) return;
    setRequestError(null);
    try {
      await declineConsent(token, request.id);
      dropRequest(request.id);
    } catch (err) {
      setRequestError(err instanceof ApiError ? err.message : "We couldn't decline that request. Try again.");
    }
  }

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  function retry() {
    setError(null);
    setConversations(null);
    fetchConversations();
  }

  if (!hydrated) return null;
  if (!token) return <AuthRequired />;

  return (
    <main className="page messages-page">
      <PageHeader title="Messages" subtitle="Private conversations, opened only when both of you agree." />

      {requests.length > 0 ? (
        <section className="req-section" aria-labelledby="req-title">
          <h2 id="req-title" className="req-section__title">
            Requests <span className="req-section__count">{requests.length}</span>
          </h2>
          <p className="req-section__hint">Accept to start a private chat with them. Decline if youAccept to start a private chat. They won&apos;t see your phone or email.apos;d rather not.</p>
          {requestError ? <p className="notice notice--error" role="alert">{requestError}</p> : null}
          <ul className="conv-list" aria-label="Message requests">
            {requests.map((r) => (
              <RequestRow key={r.id} request={r} onAccept={accept} onDecline={decline} />
            ))}
          </ul>
        </section>
      ) : null}

      {error ? (
        <div className="notice notice--error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <p>{error}</p>
          <button type="button" className="ghost" onClick={retry}>
            Try again
          </button>
        </div>
      ) : conversations === null ? (
        <ul className="conv-list" aria-busy="true" aria-label="Loading conversations">
          {[0, 1, 2].map((i) => (
            <li key={i} className="conv-row conv-row--skeleton">
              <Skeleton className="skeleton--avatar" />
              <span className="conv-row__body">
                <Skeleton width="40%" />
                <Skeleton width="75%" />
              </span>
            </li>
          ))}
        </ul>
      ) : conversations.length === 0 && requests.length === 0 ? (
        <EmptyState
          Icon={MessageCircle}
          title="No conversations yet"
          action={
            <Link href="/feed" className="btn-secondary">
              Browse open requests
            </Link>
          }
        >
          When someone accepts your request to talk, or you accept theirs, the conversation appears here.
        </EmptyState>
      ) : conversations.length === 0 ? null : (
        <ul className="conv-list" aria-label="Conversations">
          {conversations.map((conversation) => (
            <ConversationRow key={conversation.id} conversation={conversation} myId={myId} />
          ))}
        </ul>
      )}
    </main>
  );
}
