"use client";

import { useId } from "react";

import type { SocietyOption } from "@/lib/types/api";

const MAX_SUGGESTIONS = 4;

const letters = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/** Societies already on HealAll that look like what's being typed. */
export function suggestSocieties(typed: string, societies: readonly SocietyOption[]): string[] {
  const term = letters(typed);
  if (term.length < 2 || societies.some((s) => s.name === typed.trim())) return [];
  return societies
    .filter((s) => {
      const name = letters(s.name);
      // The first few letters are enough, so a slip later on still finds it.
      return name.includes(term) || (term.length > 4 && name.startsWith(term.slice(0, 4)));
    })
    .slice(0, MAX_SUGGESTIONS)
    .map((s) => s.name);
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  societies: readonly SocietyOption[];
}

/** Optional housing society, with the spellings other members already used. */
export function SocietyField({ value, onChange, societies }: Props) {
  const hintId = useId();
  const suggestions = suggestSocieties(value, societies);
  return (
    <div className="society-field">
      <label>
        Society or locality (optional)
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="For example: Palm Grove Heights"
          maxLength={80}
          autoComplete="off"
          aria-describedby={hintId}
        />
      </label>
      {suggestions.length > 0 ? (
        <div className="society-field__suggestions" role="group" aria-label="Societies already on HealAll">
          {suggestions.map((name) => (
            <button key={name} type="button" className="chip-toggle" onClick={() => onChange(name)}>
              {name}
            </button>
          ))}
        </div>
      ) : null}
      <p id={hintId} className="compose-hint">
        Every signed-in member will see this next to your name, so neighbours can find your request. Leave out the
        tower and flat. You can remove it at any time.
      </p>
    </div>
  );
}
