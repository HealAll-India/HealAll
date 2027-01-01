"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ANNOUNCEMENTS_SEEN } from "@/components/layout/use-announcement-count";
import { listAnnouncements, markAnnouncementsSeen } from "@/lib/api/announcements";
import { ApiError } from "@/lib/api/client";
import type { Announcement, AnnouncementList } from "@/lib/types/api";

interface State {
  items: Announcement[] | null;
  hasMore: boolean;
  error: string | null;
}

const LOADING: State = { items: null, hasMore: false, error: null };

/**
 * The announcements list, one page at a time. Loading it marks everything as
 * seen, but what was new when the page opened keeps its label until the
 * member leaves. `first` is shown until then, and nothing loads before
 * `ready`, when it is known who is signed in.
 */
export function useAnnouncements(token: string | null, first: AnnouncementList | null, ready: boolean) {
  const [state, setState] = useState<State>(() =>
    first ? { items: first.items, hasMore: first.has_next, error: null } : LOADING
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const nextPage = useRef(2);
  const newIds = useRef(new Set<string>());
  // Only the latest load may write its result.
  const run = useRef(0);

  const withLabels = useCallback((items: Announcement[]) => {
    for (const item of items) if (item.is_new) newIds.current.add(item.id);
    return items.map((item) => ({ ...item, is_new: newIds.current.has(item.id) }));
  }, []);

  const reload = useCallback(async () => {
    const mine = ++run.current;
    try {
      const list = await listAnnouncements(token);
      if (mine !== run.current) return;
      nextPage.current = 2;
      setState({ items: withLabels(list.items), hasMore: list.has_next, error: null });
      if (!list.latest_at) return;
      // The badge can wait: a failure here only means it shows again next time.
      if (token) await markAnnouncementsSeen(token, list.latest_at).catch(() => undefined);
      window.dispatchEvent(new Event(ANNOUNCEMENTS_SEEN));
    } catch (err) {
      if (mine !== run.current) return;
      // The site goes out minutes before the API does. An API without announcements has none to show.
      if (err instanceof ApiError && err.status === 404) return setState({ items: [], hasMore: false, error: null });
      const error = err instanceof ApiError ? err.message : "We couldn't load the announcements.";
      setState((prev) => ({ ...prev, error }));
    }
  }, [token, withLabels]);

  useEffect(() => {
    if (ready) void reload();
  }, [ready, reload]);

  async function loadMore() {
    const mine = run.current;
    setLoadingMore(true);
    try {
      const list = await listAnnouncements(token, nextPage.current);
      if (mine !== run.current) return;
      nextPage.current += 1;
      setState((prev) => {
        // One posted meanwhile pushes the last one of a page onto the next.
        const shown = new Set(prev.items?.map((item) => item.id));
        const older = withLabels(list.items).filter((item) => !shown.has(item.id));
        return { items: [...(prev.items ?? []), ...older], hasMore: list.has_next, error: null };
      });
    } catch (err) {
      const error = err instanceof ApiError ? err.message : "We couldn't load older announcements.";
      if (mine === run.current) setState((prev) => ({ ...prev, error }));
    } finally {
      setLoadingMore(false);
    }
  }

  return { ...state, loadingMore, reload, loadMore };
}
