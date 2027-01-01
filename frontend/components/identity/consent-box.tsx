import Link from "next/link";

import type { ConsentPoint } from "@/lib/identity/consent";

interface Props {
  points: readonly ConsentPoint[];
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** What happens to the ID, in full, above the box that agrees to it. */
export function ConsentBox({ points, label, checked, onChange }: Props) {
  return (
    <div className="idv-consent">
      <dl className="idv-consent__points">
        {points.map((point) => (
          <div key={point.title}>
            <dt>{point.title}</dt>
            <dd>{point.text}</dd>
          </div>
        ))}
      </dl>
      <label className="idv-check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>{label}</span>
      </label>
      <p className="idv-hint">
        More in our <Link href="/privacy-policy">privacy policy</Link>.
      </p>
    </div>
  );
}
