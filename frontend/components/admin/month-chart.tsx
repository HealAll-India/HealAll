interface Props {
  title: string;
  hint?: string;
  /** Oldest first; the last one is the current, unfinished month. Null: not counted that month. */
  points: { month: string; value: number | null }[];
}

function monthName(iso: string, style: "short" | "long"): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", {
    month: style,
    ...(style === "long" ? { year: "numeric" } : {}),
  });
}

/** The next round number that splits evenly in two: 7 → 10, 130 → 200. */
export function niceMax(value: number): number {
  if (value <= 2) return 2;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 6, 8, 10].find((s) => s * magnitude >= value) ?? 10;
  return step * magnitude;
}

/** One number per month as columns. Every value is also in the page's table. */
export function MonthChart({ title, hint, points }: Props) {
  const max = niceMax(Math.max(0, ...points.map((p) => p.value ?? 0)));
  const last = points.length - 1;

  return (
    <figure className={`month-chart${points.length > 6 ? " month-chart--dense" : ""}`}>
      <figcaption className="month-chart__caption">
        <span className="month-chart__title">{title}</span>
        {hint ? <span className="month-chart__hint">{hint}</span> : null}
      </figcaption>
      <div className="month-chart__plot">
        <div className="month-chart__axis" aria-hidden="true">
          {[max, max / 2, 0].map((tick) => (
            <span key={tick}>{tick.toLocaleString("en-IN")}</span>
          ))}
        </div>
        <ol className="month-chart__columns">
          {points.map(({ month, value }, i) => {
            const amount = value === null ? "not counted" : value.toLocaleString("en-IN");
            const soFar = i === last ? " so far" : "";
            return (
              // Focusable by touch, not by Tab: keyboard users have the table.
              <li key={month} className="month-chart__slot" tabIndex={-1}>
                <span className="sr-only">
                  {monthName(month, "long")}: {amount}
                  {value === null ? "" : soFar}
                </span>
                <span className="month-chart__track" aria-hidden="true">
                  {value ? (
                    <span
                      className={`month-chart__bar${i === last ? " month-chart__bar--partial" : ""}`}
                      style={{ height: `${(value / max) * 100}%` }}
                    />
                  ) : null}
                </span>
                <span className="month-chart__month" aria-hidden="true">
                  {monthName(month, "short").slice(0, 3)}
                </span>
                <span className="month-chart__tip" aria-hidden="true">
                  <strong>{amount}</strong> {monthName(month, "long")}
                  {value === null ? "" : soFar}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </figure>
  );
}
