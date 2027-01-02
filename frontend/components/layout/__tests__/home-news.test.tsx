import { act, screen } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useAuthStore } from "@/lib/stores/auth-store";
import type { UserInfo } from "@/lib/types/api";

const nav = vi.hoisted(() => ({ pathname: "/", segments: [] as string[] }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSelectedLayoutSegments: () => nav.segments,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next/image", () => ({ default: () => null }));
// Signed-in reads wait a few milliseconds to go out together. The last test could
// end first, and the read then failed without a page, and the whole run with it.
vi.mock("@/lib/api/bundle", () => ({ bundledRead: (target: string) => fetch(target) }));

import { AppShell } from "../app-shell";

const NEWS = { id: "a", title: "You can verify your ID", created_at: new Date().toISOString() };
const page = <AppShell latestNews={NEWS}><p>page</p></AppShell>;
const notice = () => screen.queryByRole("region", { name: "New announcement" });

let root: Root | undefined;
/** Loads the page as a browser does: the server's HTML first, then React takes over. */
async function open(respond: (url: string) => unknown) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(respond(String(url)))));
  const address = nav.pathname;
  // What the live site gives the server when it rebuilds the home page.
  if (address === "/") nav.pathname = "/index";
  const html = renderToString(page);
  nav.pathname = address;
  const box = document.body.appendChild(document.createElement("div"));
  box.innerHTML = html;
  const mismatches = vi.fn();
  await act(async () => void (root = hydrateRoot(box, page, { onRecoverableError: mismatches })));
  expect(mismatches).not.toHaveBeenCalled();
  return html;
}

beforeEach(() => {
  nav.pathname = "/";
  nav.segments = [];
  useAuthStore.getState().clearSession();
});
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

it("has the notice in the home page's HTML, and keeps it", async () => {
  expect(await open(() => NEWS)).toContain(NEWS.title);
  expect(notice()).toHaveTextContent(NEWS.title);
});

it("leaves it out of other pages' HTML, where a member may be reading", async () => {
  nav.pathname = "/community";
  nav.segments = ["community"];
  expect(await open(() => NEWS)).not.toContain(NEWS.title);
  expect(notice()).toHaveTextContent(NEWS.title);
});

it("takes it away from a member who has seen it", async () => {
  useAuthStore.getState().setSession("t", { id: "me", name: "Asha Rao", roles: ["helper"], verification_level: 1 } as UserInfo);
  await open((url) => (url.includes("latest-announcement") ? NEWS : { unread: 0 }));
  expect(fetch).toHaveBeenCalledWith("/v1/announcements/unread");
  expect(notice()).toBeNull();
});
