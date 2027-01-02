"use client";

import { type ReactNode, useState } from "react";
import { CircleAlert, Megaphone, Plus } from "lucide-react";

import { AuthRequired } from "@/components/ui/auth-required";
import { EmptyState } from "@/components/ui/empty-state";
import { Flash } from "@/components/ui/flash";
import { PageHeader } from "@/components/ui/page-header";
import { ListSkeleton } from "@/components/ui/skeleton";
import { type AnnouncementDraft, createAnnouncement, deleteAnnouncement, updateAnnouncement } from "@/lib/api/announcements";
import { ApiError } from "@/lib/api/client";
import { refreshNews } from "@/lib/api/public";
import { ANNOUNCEMENTS_PUBLIC } from "@/lib/data/announcements";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { Announcement, AnnouncementList } from "@/lib/types/api";

import { AnnouncementCard } from "./announcement-card";
import { AnnouncementForm } from "./announcement-form";
import { useAnnouncements } from "./use-announcements";

/** Who may post, edit and delete. The API checks the same roles and is the real guard. */
const ADMIN_ROLES = ["admin", "head_admin"];

interface Props {
  /** What the server put in the page for everyone, shown until the browser has asked the API itself. */
  first?: AnnouncementList | null;
  /** The row of videos, which the server puts together. */
  videos?: ReactNode;
}

export function AnnouncementsPage({ first = null, videos = null }: Props) {
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  if (!ANNOUNCEMENTS_PUBLIC && !hydrated) return null;
  if (!ANNOUNCEMENTS_PUBLIC && !token) return <AuthRequired />;
  return <Announcements first={first} token={token} ready={hydrated} videos={videos} />;
}

/** `ready`: the browser has taken over, so who is signed in is known. */
function Announcements({ first, token, ready, videos }: Required<Props> & { token: string | null; ready: boolean }) {
  const hasAdminRole = useAuthStore((s) => s.user?.roles?.some((role) => ADMIN_ROLES.includes(role)) ?? false);
  const isAdmin = ready && hasAdminRole;
  const { items, hasMore, error, loadingMore, reload, loadMore } = useAnnouncements(token, first, ready);
  // The id being edited, "new", or null when no form is open.
  const [form, setForm] = useState<string | null>(null);
  // The one this admin has just posted, whose ways to share are open.
  const [justPosted, setJustPosted] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  /** Runs an admin's change, then shows the list as the API now has it. */
  async function change(action: (token: string) => Promise<unknown>, message: string) {
    if (!token) return;
    setDone(null);
    setFailed(null);
    setJustPosted(null);
    await action(token);
    void refreshNews();
    setForm(null);
    setDone(message);
    await reload();
  }

  /** The same for a card's own buttons, which have nowhere to show an error. */
  async function changeFromCard(action: (token: string) => Promise<unknown>, message: string) {
    try {
      await change(action, message);
    } catch (err) {
      setFailed(err instanceof ApiError ? err.message : "That didn't work. Please try again.");
    }
  }

  async function post(token: string, draft: AnnouncementDraft) {
    const posted = await createAnnouncement(token, draft);
    setJustPosted(posted.id);
  }

  function card(item: Announcement) {
    if (isAdmin && form === item.id) {
      return (
        <AnnouncementForm
          editing={item}
          onCancel={() => setForm(null)}
          onSave={(draft: AnnouncementDraft) => change((t) => updateAnnouncement(t, item.id, draft), "Changes saved.")}
        />
      );
    }
    return (
      <AnnouncementCard
        item={item}
        startSharing={item.id === justPosted}
        manage={
          isAdmin
            ? {
                onEdit: () => {
                  setJustPosted(null);
                  setForm(item.id);
                },
                onPin: () =>
                  changeFromCard(
                    (t) => updateAnnouncement(t, item.id, { pinned: !item.pinned }),
                    item.pinned ? "Unpinned." : "Pinned to the top.",
                  ),
                onDelete: () => changeFromCard((t) => deleteAnnouncement(t, item.id), "Announcement deleted."),
              }
            : undefined
        }
      />
    );
  }

  return (
    <main className="page news-page">
      <PageHeader
        title="Announcements"
        subtitle="News from the HealAll team."
        actions={
          isAdmin && form !== "new" ? (
            <button type="button" onClick={() => setForm("new")}>
              <Plus size={18} aria-hidden="true" /> New announcement
            </button>
          ) : null
        }
      />

      {videos}

      {isAdmin && form === "new" ? (
        <AnnouncementForm
          onCancel={() => setForm(null)}
          onSave={(draft) => change((t) => post(t, draft), ANNOUNCEMENTS_PUBLIC ? "Posted. You can share it now." : "Posted.")}
        />
      ) : null}

      {error ? (
        <div className="notice notice--error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <p>{error}</p>
          <button type="button" className="ghost btn-sm" onClick={() => void reload()}>Try again</button>
        </div>
      ) : null}

      {items === null ? (
        error ? null : <ListSkeleton count={2} label="Loading announcements" />
      ) : items.length === 0 ? (
        <EmptyState Icon={Megaphone} title="No announcements yet">
          When the HealAll team has news, you&apos;ll find it here.
        </EmptyState>
      ) : (
        <ul className="news-list">
          {items.map((item) => (
            <li key={item.id}>{card(item)}</li>
          ))}
        </ul>
      )}

      {hasMore ? (
        <button type="button" className="ghost news-page__more" disabled={loadingMore} onClick={() => void loadMore()}>
          {loadingMore ? "Loading…" : "Show older"}
        </button>
      ) : null}
      <Flash success={done} error={failed} />
    </main>
  );
}
