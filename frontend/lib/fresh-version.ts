/** Loading the version of HealAll that is live now, for a page that was left open or kept by the browser. */

/** The commit this build came from; empty outside Vercel, which turns the check off. Set in next.config.ts. */
export const RUNNING_VERSION = process.env.HEALALL_VERSION ?? "";

/** Pages people only read. Anywhere else (sign-in, messages, forms) a reload could cost someone their place. */
const READING_PAGES = [
  /^\/$/,
  /^\/(feed|cases|members|community|changelog|contributors|child-safety|privacy-policy|terms)$/,
  /^\/announcements(\/[^/]+)?$/,
  /^\/posts\/(?!new$)[^/]+$/,
];

/** An open menu, dialog or share list, a chosen filter or a film. */
const IN_USE = [
  '[aria-expanded="true"]',
  '[role="dialog"]',
  "dialog[open]",
  '[aria-pressed="true"]:not(:first-child)',
  'iframe[src*="youtube"]',
].join(",");

const FIELDS = "input, textarea, select, [contenteditable]";

function hasContent(field: Element): boolean {
  if (field instanceof HTMLSelectElement) return field.selectedIndex > 0;
  if (field instanceof HTMLTextAreaElement) return field.value !== "";
  if (field instanceof HTMLInputElement) {
    if (field.type === "checkbox" || field.type === "radio") return field.checked;
    return field.type !== "hidden" && field.value !== "";
  }
  return Boolean(field.textContent);
}

/**
 * Whether a reload now would lose nothing: no typing, unsent words, chosen
 * file, open form or anything being sent. `used` says whether the person has
 * touched this page: if not, a busy page is only loading.
 */
export function canReload(path: string, used: boolean): boolean {
  if (!READING_PAGES.some((reading) => reading.test(path))) return false;
  if (document.activeElement?.matches(FIELDS) || document.querySelector(IN_USE)) return false;
  if (used && document.querySelector('[aria-busy="true"]')) return false;
  return !Array.from(document.querySelectorAll(FIELDS)).some(hasContent);
}

/** The version that is live now, or null when we can't tell quickly. */
export async function liveVersion(): Promise<string | null> {
  try {
    // A slower answer would reload the page under someone who has started reading.
    const res = await fetch("/version", { cache: "no-store", signal: AbortSignal.timeout(5_000) });
    return res.ok ? (await res.text()).trim() || null : null;
  } catch {
    return null; // Offline, or too slow: the next return asks again.
  }
}

/** Whether this page itself came from a reload in the last minute, so a reload can never lead to another. */
export function justReloaded(): boolean {
  const [load] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return load?.type === "reload" && performance.now() < 60_000;
}
