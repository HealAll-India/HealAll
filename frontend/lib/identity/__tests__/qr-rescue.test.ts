import { describe, expect, it } from "vitest";

import { turnBox } from "@/lib/identity/cover";
import { busyAreas, sharpenGrey } from "@/lib/identity/qr-rescue";

const SIDE = 640;

/** Plain paper with a block of 4-pixel squares, dark on one side, and grain all over. */
function photo(code?: { x: number; y: number; size: number }) {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const squares = Array.from({ length: SIDE * SIDE }, () => random() < 0.5);
  return Uint8ClampedArray.from({ length: SIDE * SIDE }, (_, i) => {
    const [x, y] = [i % SIDE, Math.floor(i / SIDE)];
    const inside = code && x >= code.x && y >= code.y && x < code.x + code.size && y < code.y + code.size;
    const ink = inside && squares[Math.floor(y / 4) * SIDE + Math.floor(x / 4)];
    const light = 0.5 + x / SIDE / 2;
    return (ink ? 40 : 220) * light + random() * 24;
  });
}

describe("busyAreas", () => {
  it("finds the code in a grainy photo with uneven light", () => {
    const [area] = busyAreas(photo({ x: 320, y: 160, size: 256 }), SIDE, SIDE);
    expect(Math.abs(area.x - 320)).toBeLessThanOrEqual(16);
    expect(Math.abs(area.y - 160)).toBeLessThanOrEqual(16);
    expect(Math.abs(area.width - 256)).toBeLessThanOrEqual(32);
    expect(Math.abs(area.height - 256)).toBeLessThanOrEqual(32);
  });

  it("finds nothing on a blank picture", () => {
    expect(busyAreas(new Uint8ClampedArray(SIDE * SIDE).fill(200), SIDE, SIDE)).toEqual([]);
  });
});

describe("sharpenGrey", () => {
  it("widens the gap between light and dark, and leaves flat paper alone", () => {
    const row = Uint8ClampedArray.from({ length: 40 * 40 }, (_, i) => (i % 40 < 20 ? 100 : 140));
    const sharp = sharpenGrey(row, 40, 40, 2, false);
    expect(sharp[20 * 40 + 19]).toBeLessThan(100);
    expect(sharp[20 * 40 + 20]).toBeGreaterThan(140);
    expect(sharp[20 * 40 + 2]).toBe(100);
  });
});

describe("turnBox", () => {
  it("keeps a box over the same spot when the picture turns right", () => {
    // Top left corner goes to the top right.
    expect(turnBox({ x1: 0, y1: 0, x2: 0.5, y2: 0.25 })).toEqual({ x1: 1, y1: 0, x2: 0.75, y2: 0.5 });
  });

  it("comes back after four turns", () => {
    const box = { x1: 0.25, y1: 0.5, x2: 0.75, y2: 0.625 };
    expect([1, 2, 3, 4].reduce(turnBox, box)).toEqual(box);
  });
});
