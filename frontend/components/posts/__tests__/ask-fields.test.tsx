import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/posts", () => ({ getSocieties: vi.fn() }));

import { SocietyField, suggestSocieties } from "@/components/posts/society-field";
import { WhoForSection } from "@/components/posts/who-for-section";
import { getSocieties } from "@/lib/api/posts";
import { useSocieties } from "@/lib/hooks/use-societies";

const SOCIETIES = [
  { name: "Palm Grove Heights", count: 3 },
  { name: "Lotus Court", count: 1 },
];

describe("suggestSocieties", () => {
  it("finds a society by part of its name, any case or spacing, or with a slip", () => {
    for (const typed of ["palm", "PalmGrove", "grove h", "Palm Groove Hts"]) {
      expect(suggestSocieties(typed, SOCIETIES)).toEqual(["Palm Grove Heights"]);
    }
  });

  it("stays quiet with nothing to add", () => {
    for (const typed of ["", "p", "Palm Grove Heights", "Rose Villas"]) {
      expect(suggestSocieties(typed, SOCIETIES)).toEqual([]);
    }
  });
});

describe("SocietyField", () => {
  it("is optional, says who sees it, and fills in a picked spelling", () => {
    const onChange = vi.fn();
    render(<SocietyField value="lotus" onChange={onChange} societies={SOCIETIES} />);
    const input = screen.getByLabelText(/Society or locality \(optional\)/) as HTMLInputElement;
    expect(input.required).toBe(false);
    expect(screen.getByText(/Every signed-in member will see this next to your name/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Lotus Court" }));
    expect(onChange).toHaveBeenCalledWith("Lotus Court");
  });
});

describe("WhoForSection", () => {
  const props = { consent: false, onChange: vi.fn(), onConsent: vi.fn() };

  it("asks nothing more when it's for me", () => {
    render(<WhoForSection {...props} value={null} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByLabelText("Someone else"));
    expect(props.onChange).toHaveBeenCalledWith("family");
  });

  it("needs their OK, or a guardian's for a child", () => {
    const { rerender } = render(<WhoForSection {...props} value="friend" />);
    expect((screen.getByRole("checkbox", { name: /They know I'm asking/ }) as HTMLInputElement).required).toBe(true);
    rerender(<WhoForSection {...props} value="child" />);
    expect(screen.getByRole("checkbox", { name: /parent or guardian/ })).toBeTruthy();
    expect(screen.getByText(/Leave out the child's name/)).toBeTruthy();
  });
});

describe("useSocieties", () => {
  it("stays off on an API that doesn't have it", async () => {
    vi.mocked(getSocieties).mockRejectedValueOnce(new Error("404"));
    const { result } = renderHook(() => useSocieties("token", "Pune, Maharashtra"));
    await waitFor(() => expect(getSocieties).toHaveBeenCalled());
    expect(result.current).toEqual({ supported: false, societies: [] });
  });

  it("never shows one city's societies under another", async () => {
    vi.mocked(getSocieties).mockResolvedValueOnce({ items: SOCIETIES }).mockReturnValueOnce(new Promise(() => {}));
    const { result, rerender } = renderHook(({ city }) => useSocieties("token", city), {
      initialProps: { city: "Pune, Maharashtra" },
    });
    await waitFor(() => expect(result.current.societies).toEqual(SOCIETIES));
    rerender({ city: "Nashik, Maharashtra" });
    expect(result.current).toEqual({ supported: true, societies: [] });
  });
});
