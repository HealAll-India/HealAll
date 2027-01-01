"use client";

import { useId } from "react";
import { Building2, Gauge, MapPin, Search } from "lucide-react";

import { CATEGORIES, URGENCIES } from "@/lib/ui/post-meta";
import type { FeedFilters, SocietyOption } from "@/lib/types/api";

import { unionCities } from "./feed-query";

const URGENCY_FILTERS = URGENCIES.filter((u) => u.badge);

interface Props {
  filters: FeedFilters;
  searchInput: string;
  cities: readonly string[];
  /** Societies in the chosen city. The filter hides when there are none. */
  societies?: readonly SocietyOption[];
  onSearchInput: (value: string) => void;
  onSearchSubmit: () => void;
  onChange: (partial: Partial<Omit<FeedFilters, "search">>) => void;
}

/** Search, city, society, urgency and category filters — always above the list. */
export function FeedControls({ filters, searchInput, cities, societies = [], onSearchInput, onSearchSubmit, onChange }: Props) {
  const searchId = useId();
  const cityOptions = unionCities(cities, [], filters.city);

  return (
    <div className="feed-controls">
      <div className="feed-controls__bar">
        <form
          role="search"
          className="feed-field feed-field--search"
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit();
          }}
        >
          <label htmlFor={searchId} className="sr-only">
            Search requests
          </label>
          <Search size={18} className="feed-field__icon" aria-hidden="true" />
          <input
            id={searchId}
            type="search"
            placeholder="Search requests"
            autoComplete="off"
            enterKeyHint="search"
            maxLength={100}
            value={searchInput}
            onChange={(e) => onSearchInput(e.target.value)}
          />
        </form>

        <label className="feed-field feed-field--city">
          <span className="sr-only">City</span>
          <MapPin size={18} className="feed-field__icon" aria-hidden="true" />
          <select value={filters.city} onChange={(e) => onChange({ city: e.target.value })}>
            <option value="">All cities</option>
            {cityOptions.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>
        </label>

        <label className="feed-field feed-field--urgency">
          <span className="sr-only">Urgency</span>
          <Gauge size={18} className="feed-field__icon" aria-hidden="true" />
          <select value={filters.urgency} onChange={(e) => onChange({ urgency: e.target.value })}>
            <option value="">Any urgency</option>
            {URGENCY_FILTERS.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        </label>

        {filters.city && (societies.length > 0 || filters.society) ? (
          <label className="feed-field feed-field--society">
            <span className="sr-only">Society</span>
            <Building2 size={18} className="feed-field__icon" aria-hidden="true" />
            <select value={filters.society} onChange={(e) => onChange({ society: e.target.value })}>
              <option value="">All societies in {filters.city.split(",")[0]}</option>
              {filters.society && !societies.some((s) => s.name === filters.society) ? (
                <option value={filters.society}>{filters.society}</option>
              ) : null}
              {societies.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name} ({s.count})
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className="chip-rail feed-chips" role="group" aria-label="Category">
        <button
          type="button"
          className="chip-toggle"
          aria-pressed={filters.category === ""}
          onClick={() => onChange({ category: "" })}
        >
          All
        </button>
        {CATEGORIES.map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            className="chip-toggle"
            aria-pressed={filters.category === value}
            onClick={() => onChange({ category: value })}
          >
            <Icon size={18} className={`cat-tone--${value}`} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
