"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError } from "@/lib/api/client";
import { listMembers } from "@/lib/api/members";
import type { MemberCard } from "@/lib/types/api";

export interface MemberFilters {
  city: string;
  skill: string;
}

const NO_FILTERS: MemberFilters = { city: "", skill: "" };

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : "We couldn't load members. Check your connection and try again.";
}

/**
 * The member list: filters, the first page and "Show more" pages. A slow
 * answer to an earlier filter never replaces a newer one.
 */
export function useMembers(token: string, memberId: string) {
  const [filters, setFilters] = useState<MemberFilters>(NO_FILTERS);
  /** `null` until the first page for these filters is here. */
  const [items, setItems] = useState<MemberCard[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [listed, setListed] = useState<boolean | null>(null);
  const [choices, setChoices] = useState<{ cities: string[]; skills: string[] }>({ cities: [], skills: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  // A renewed token must not load the list again.
  const tokenRef = useRef(token);
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const load = useCallback(
    async (wanted: MemberFilters, after: string | null) => {
      const id = ++seq.current;
      setLoading(true);
      setError(null);
      try {
        const page = await listMembers(tokenRef.current, memberId, { ...wanted, cursor: after ?? undefined });
        if (id !== seq.current) return;
        setItems((shown) => (after && shown ? [...shown, ...page.items] : page.items));
        setCursor(page.next_cursor);
        setListed(page.you_are_listed);
        if (page.cities && page.skills) setChoices({ cities: page.cities, skills: page.skills });
      } catch (err) {
        if (id !== seq.current) return;
        if (!after) setItems(null);
        setError(errorMessage(err));
      } finally {
        if (id === seq.current) setLoading(false);
      }
    },
    [memberId],
  );

  useEffect(() => {
    void load(filters, null);
  }, [filters, load]);

  const showMore = useCallback(() => {
    if (cursor && !loading) void load(filters, cursor);
  }, [cursor, loading, load, filters]);

  return {
    filters,
    setFilter: useCallback((change: Partial<MemberFilters>) => setFilters((f) => ({ ...f, ...change })), []),
    clearFilters: useCallback(() => setFilters(NO_FILTERS), []),
    choices,
    items,
    listed,
    hasMore: cursor !== null,
    loading,
    error,
    showMore,
    retry: useCallback(() => void load(filters, items === null ? null : cursor), [load, filters, items, cursor]),
  };
}
