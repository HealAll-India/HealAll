import { CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";

interface Props {
  label: string;
  used: number;
  limit: number;
  /** "12 of 100 emails" */
  amount: string;
  /** What happens at the limit. */
  consequence: string;
}

/** How close one plan limit is: calm below 70%, then a warning, then urgent from 90%. */
export function LimitMeter({ label, used, limit, amount, consequence }: Props) {
  const share = limit > 0 ? used / limit : 0;
  const level = share >= 0.9 ? "danger" : share >= 0.7 ? "warning" : "ok";
  const Icon = level === "danger" ? CircleAlert : level === "warning" ? TriangleAlert : CircleCheck;
  const status = share >= 1 ? "At the limit" : level === "danger" ? "Almost full" : level === "warning" ? "Getting close" : "Plenty of room";

  return (
    <li className={`limit-meter limit-meter--${level}`}>
      <div className="limit-meter__head">
        <span className="limit-meter__label">{label}</span>
        <span className="limit-meter__status">
          <Icon size={16} aria-hidden="true" />
          {status}
        </span>
      </div>
      <div
        className="limit-meter__track"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
        aria-valuetext={amount}
      >
        <span className="limit-meter__fill" style={{ width: `${Math.min(share, 1) * 100}%` }} />
      </div>
      <p className="limit-meter__note">
        <strong>{amount}.</strong> {consequence}
      </p>
    </li>
  );
}
