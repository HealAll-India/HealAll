import { describe, expect, it } from "vitest";

import { TITLE_GAP, TITLE_LINE, bodyLineHeight, clamp, layoutStory, wrap } from "../story-layout";

/** Every letter is half as wide as the type is tall. */
const measure = (text: string, size: number) => Array.from(text).length * size * 0.5;
const ten = (text: string) => Array.from(text).length;

describe("wrap", () => {
  it("breaks at spaces and keeps the text's own line breaks", () => {
    expect(wrap("one two three\n\nfour", 9, ten)).toEqual(["one two", "three", "", "four"]);
  });

  it("splits a word that's too long, but never a letter from its matra", () => {
    expect(wrap("a abcdefghijkl", 5, ten)).toEqual(["a", "abcde", "fghij", "kl"]);
    expect(wrap("कीकीकी", 3, ten)).toEqual(["की", "की", "की"]);
  });
});

describe("clamp", () => {
  it("shows that something is left out, within the width", () => {
    expect(clamp(["aaaa.", "", "bbbbb", "c"], 3, 5, ten)).toEqual(["aaaa.", "", "bbbb…"]);
    expect(clamp(["aaaa.", "", "b"], 2, 5, ten)).toEqual(["aaaa…"]);
    expect(clamp(["a"], 1, 5, ten)).toEqual(["a"]);
    expect(clamp(["a"], 0, 5, ten)).toEqual([]);
  });
});

describe("layoutStory", () => {
  const box = { width: 816, height: 840 };
  const fit = (title: string, body: string) => layoutStory({ title, body }, box, { title: measure, body: measure });

  it("uses large type for a short title and shows a short text whole", () => {
    const story = fit("We're back", "Thank you for waiting.");
    expect(story).toMatchObject({ titleSize: 84, title: ["We're back"], bodySize: 42, body: ["Thank you for waiting."] });
  });

  it("makes the text a little smaller when that shows all of it", () => {
    const story = fit("We're back", "word ".repeat(92).trim());
    expect(story.bodySize).toBe(38);
    expect(story.body.join(" ")).toBe("word ".repeat(92).trim());
  });

  it.each([
    ["the longest title and text the API allows", "word ".repeat(24).trim(), "word ".repeat(1000).trim()],
    ["words with no spaces", "W".repeat(120), "m".repeat(5000)],
    ["many short lines", "Title", "a\n".repeat(400)],
  ])("fits %s, with the whole title", (_, title, body) => {
    const story = fit(title, body);
    expect(story.title.join(" ").replace(/ /g, "")).toBe(title.replace(/ /g, ""));
    for (const line of story.title) expect(measure(line, story.titleSize)).toBeLessThanOrEqual(box.width);
    for (const line of story.body) expect(measure(line, story.bodySize)).toBeLessThanOrEqual(box.width);
    const used = story.title.length * story.titleSize * TITLE_LINE + TITLE_GAP;
    const text = story.body.reduce((sum, line) => sum + bodyLineHeight(line, story.bodySize), 0);
    expect(used + text).toBeLessThanOrEqual(box.height);
    expect(story.body.at(-1)).toMatch(/…$/);
  });
});
