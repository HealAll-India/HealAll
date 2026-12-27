import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(__dirname, "../styles/compose.css"), "utf-8");

describe("map picker stacking", () => {
  it("keeps Leaflet's controls inside the map so sticky action bars stay on top", () => {
    const rule = css.match(/\.map-picker-frame\s*\{[^}]*\}/)?.[0] ?? "";
    expect(rule).toMatch(/isolation:\s*isolate/);
    expect(rule).toMatch(/position:\s*relative/);
    expect(rule).toMatch(/z-index:\s*0/);
  });
});
