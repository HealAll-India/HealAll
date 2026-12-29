"use client";

import { ON_BEHALF_OF } from "@/lib/ui/on-behalf-of";
import type { OnBehalfOf } from "@/lib/types/api";

interface Props {
  value: OnBehalfOf | null;
  consent: boolean;
  onChange: (value: OnBehalfOf | null) => void;
  onConsent: (given: boolean) => void;
}

/** "Who is it for?" on the Ask form: me, or someone else with their OK. */
export function WhoForSection({ value, consent, onChange, onConsent }: Props) {
  const chosen = ON_BEHALF_OF.find((o) => o.value === value);
  return (
    <section className="card stack" aria-labelledby="compose-who">
      <h2 id="compose-who" className="compose-section">Who is it for?</h2>
      <div className="segmented" role="radiogroup" aria-labelledby="compose-who">
        <label className="segmented__option">
          <input type="radio" name="who-for" checked={value === null} onChange={() => onChange(null)} />
          <span className="segmented__label">Me</span>
        </label>
        <label className="segmented__option">
          <input type="radio" name="who-for" checked={value !== null} onChange={() => onChange("family")} />
          <span className="segmented__label">Someone else</span>
        </label>
      </div>

      {chosen ? (
        <>
          <label>
            Who are they to you?
            <select value={chosen.value} onChange={(e) => onChange(e.target.value as OnBehalfOf)}>
              {ON_BEHALF_OF.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>
          <ul className="compose-notes">
            <li>You stay the contact. Helpers reply to you, not to them.</li>
            <li>
              {chosen.value === "child"
                ? "Leave out the child's name, age, school and photo. The HealAll team checks these requests."
                : "Leave out their name, phone number and medical details. Share those only with a helper you trust."}
            </li>
            <li>Members see that it&apos;s for someone else, but not who.</li>
          </ul>
          <label className="compose-consent">
            <input type="checkbox" checked={consent} onChange={(e) => onConsent(e.target.checked)} required />
            <span>{chosen.consent}</span>
          </label>
        </>
      ) : null}
    </section>
  );
}
