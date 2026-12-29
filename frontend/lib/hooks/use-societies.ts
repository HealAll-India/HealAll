"use client";

import { useEffect, useState } from "react";

import { getSocieties } from "@/lib/api/posts";
import type { SocietyOption } from "@/lib/types/api";

export interface SocietiesState {
  /** False until the API answers, and for good on one without societies. */
  supported: boolean;
  /** Societies on open requests in the city, busiest first. */
  societies: SocietyOption[];
}

/**
 * Societies to pick from in a city. An API from before societies ignores the
 * new request fields instead of refusing them, so nothing about societies or
 * asking for someone else shows until this endpoint has answered.
 */
export function useSocieties(token: string | null, city: string): SocietiesState {
  const [supported, setSupported] = useState(false);
  const [loaded, setLoaded] = useState<{ city: string; societies: SocietyOption[] } | null>(null);

  useEffect(() => {
    if (!token) return;
    let current = true;
    getSocieties(token, city)
      .then((res) => {
        if (!current) return;
        setSupported(true);
        setLoaded({ city, societies: res.items });
      })
      .catch(() => {
        // Optional extra: the feed and the form work without it.
      });
    return () => {
      current = false;
    };
  }, [token, city]);

  return { supported, societies: loaded?.city === city ? loaded.societies : [] };
}
