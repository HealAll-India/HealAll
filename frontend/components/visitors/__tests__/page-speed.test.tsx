import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";

type Measured = { type: "vital"; url: string; route?: string };

const given = vi.hoisted(() => vi.fn<(props: { beforeSend: (event: Measured) => Measured }) => null>(() => null));
vi.mock("@vercel/speed-insights/next", () => ({ SpeedInsights: given }));

import { PageSpeed } from "@/components/visitors/page-speed";

it("tells Vercel the kind of page, not which case it is or what follows the address", () => {
  render(<PageSpeed />);
  const { beforeSend } = given.mock.calls[0][0];
  const sent = (url: string, route?: string) => beforeSend({ type: "vital", url, route }).url;

  const site = "https://healallindia.com";
  expect(sent(`${site}/cases/6f1c0a52-3a55-4d0e-9a41-0c7f0f6f3b1e`, "/cases/[caseId]")).toBe(`${site}/cases/[caseId]`);
  expect(sent(`${site}/signup?invite=HEAL-AB12CD#top`, "/signup")).toBe(`${site}/signup`);
  expect(sent(`${site}/signup?invite=HEAL-AB12CD`)).toBe(`${site}/signup`);
});
