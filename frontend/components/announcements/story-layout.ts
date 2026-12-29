/** Where the words go in the story picture. Kept apart from the drawing so it can be tested without a canvas. */

export type Measure = (text: string, size: number) => number;

export interface StoryLayout {
  titleSize: number;
  title: string[];
  bodySize: number;
  body: string[];
}

export const TITLE_LINE = 1.16;
export const BODY_LINE = 1.43;
export const TITLE_GAP = 36;
/** The largest that keeps the title to TITLE_LINES is used, or else the smallest. */
const TITLE_SIZES = [84, 76, 68, 60, 54];
const TITLE_LINES = 5;
/** The smaller one is for texts that don't fit whole in the larger. Less than this is hard to read on a phone. */
const BODY_SIZES = [42, 38];

/** Letters as people see them, so an accent, a matra or an emoji is never split. */
function letters(text: string): string[] {
  return typeof Intl.Segmenter === "function"
    ? Array.from(new Intl.Segmenter("en-IN").segment(text), (part) => part.segment)
    : Array.from(text);
}

/** Break text into lines no wider than `width`. Its own line breaks are kept, and a too long word is split. */
export function wrap(text: string, width: number, measure: (text: string) => number): string[] {
  return text.split("\n").flatMap((paragraph) => {
    const lines: string[] = [];
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const longer = line ? `${line} ${word}` : word;
      if (measure(longer) <= width) {
        line = longer;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const letter of letters(word)) {
        if (line && measure(line + letter) > width) {
          lines.push(line);
          line = "";
        }
        line += letter;
      }
    }
    return [...lines, line];
  });
}

/** The first `max` lines, with "…" where the rest is left out. */
export function clamp(lines: string[], max: number, width: number, measure: (text: string) => number): string[] {
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, Math.max(0, max));
  while (kept.length && !kept[kept.length - 1]) kept.pop();
  if (!kept.length) return [];
  let last = letters(kept[kept.length - 1].replace(/[\s.,;:…]+$/, ""));
  while (last.length > 1 && measure(`${last.join("")}…`) > width) last = last.slice(0, -1);
  return [...kept.slice(0, -1), `${last.join("").trimEnd()}…`];
}

/** How tall a line of the text is. An empty one is only a gap between paragraphs. */
export function bodyLineHeight(line: string, size: number): number {
  return size * BODY_LINE * (line ? 1 : 0.5);
}

/** How many of the lines fit in this height. */
function linesThatFit(lines: string[], size: number, height: number): number {
  let used = 0;
  const over = lines.findIndex((line) => (used += bodyLineHeight(line, size)) > height);
  return over === -1 ? lines.length : over;
}

/** The whole title, and as much of the text as fits under it. */
export function layoutStory(
  text: { title: string; body: string },
  box: { width: number; height: number },
  measure: { title: Measure; body: Measure },
): StoryLayout {
  let titleSize = 0;
  let title: string[] = [];
  for (titleSize of TITLE_SIZES) {
    const size = titleSize;
    title = wrap(text.title, box.width, (part) => measure.title(part, size));
    if (title.length <= TITLE_LINES) break;
  }
  const left = box.height - title.length * titleSize * TITLE_LINE - TITLE_GAP;
  let bodySize = 0;
  let body: string[] = [];
  for (bodySize of BODY_SIZES) {
    const size = bodySize;
    const measureBody = (part: string) => measure.body(part, size);
    const lines = text.body ? wrap(text.body, box.width, measureBody) : [];
    const fit = linesThatFit(lines, size, left);
    body = clamp(lines, fit, box.width, measureBody);
    if (fit === lines.length) break;
  }
  return { titleSize, title, bodySize, body };
}
