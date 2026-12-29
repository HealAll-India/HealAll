import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ countVisit: vi.fn() }));
vi.mock("@/lib/api/public", () => api);

import { CountVisit, VISIT_KEY } from "@/components/visitors/count-visit";

/** 29 December 2026, 11:59 pm in India. */
const LATE = Date.UTC(2026, 11, 29, 18, 29);

/** Every event a test can fire is untrusted, so hand the listeners a person's event ourselves. */
function act(type: string, isTrusted = true) {
  for (const [name, listener] of vi.mocked(window.addEventListener).mock.calls) {
    if (name === type) (listener as (event: Event) => void)({ type, isTrusted } as Event);
  }
}

beforeEach(() => {
  localStorage.clear();
  api.countVisit.mockReset().mockResolvedValue(true);
  vi.spyOn(Date, "now").mockReturnValue(LATE);
  vi.spyOn(window, "addEventListener");
});
afterEach(() => vi.restoreAllMocks());

describe("CountVisit", () => {
  it("waits for a person to do something", () => {
    render(<CountVisit />);
    act("scroll"); // the browser restoring the page's position
    act("pointerdown", false); // a script's click
    expect(api.countVisit).not.toHaveBeenCalled();
  });

  it.each(["pointerdown", "wheel", "keydown"])("counts a new browser once on %s", async (sign) => {
    render(<CountVisit />);
    act(sign);
    act(sign);
    await waitFor(() => expect(localStorage.getItem(VISIT_KEY)).toBe("2026-12-29"));
    expect(api.countVisit.mock.calls).toEqual([[true]]);
  });

  it("says a browser counted on an earlier day isn't new", () => {
    localStorage.setItem(VISIT_KEY, "2026-12-20");
    render(<CountVisit />);
    act("keydown");
    expect(api.countVisit.mock.calls).toEqual([[false]]);
  });

  it("doesn't count again on the next page or in another tab the same day", () => {
    localStorage.setItem(VISIT_KEY, "2026-12-29");
    render(<CountVisit />);
    act("keydown");
    expect(api.countVisit).not.toHaveBeenCalled();
  });

  it("counts an app left open past midnight in India", () => {
    render(<CountVisit />);
    act("pointerdown");
    vi.mocked(Date.now).mockReturnValue(LATE + 60_000);
    act("pointerdown");
    expect(api.countVisit.mock.calls).toEqual([[true], [false]]);
    expect(localStorage.getItem(VISIT_KEY)).toBe("2026-12-30");
  });

  it.each([null, "2026-12-20"])("forgets a visit the server didn't count, so the next page tries (%s)", async (before) => {
    if (before) localStorage.setItem(VISIT_KEY, before);
    api.countVisit.mockResolvedValue(false);
    render(<CountVisit />);
    act("wheel");
    await waitFor(() => expect(localStorage.getItem(VISIT_KEY)).toBe(before));
    act("wheel");
    expect(api.countVisit).toHaveBeenCalledTimes(1);
  });

  it("counts nobody when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    render(<CountVisit />);
    expect(() => act("keydown")).not.toThrow();
    expect(api.countVisit).not.toHaveBeenCalled();
  });
});
