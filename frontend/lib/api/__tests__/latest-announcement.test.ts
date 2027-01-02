import { afterEach, expect, it, vi } from "vitest";

import { getLatestAnnouncement } from "@/lib/api/public";

const fetchApi = vi.fn();
vi.stubGlobal("fetch", fetchApi);
afterEach(() => fetchApi.mockReset());

const item = (id: string, created_at: string) => ({ id, title: `Title ${id}`, body: "Long text", pinned: id === "pinned", created_at });

it("gives the newest one's title and date only, past what is pinned", async () => {
  const items = [item("pinned", "2026-12-01T09:00:00Z"), item("new", "2026-12-29T09:00:00.1Z"), item("old", "2026-12-28T09:00:00Z")];
  fetchApi.mockResolvedValue({ ok: true, json: async () => ({ items }) });
  expect(await getLatestAnnouncement()).toEqual({ id: "new", title: "Title new", created_at: "2026-12-29T09:00:00.1Z" });
  expect(fetchApi.mock.calls[0][1]).toMatchObject({ next: { revalidate: 3600, tags: ["announcements"] } });
});

it("gives nothing when there is none, or the API doesn't answer", async () => {
  fetchApi.mockResolvedValueOnce({ ok: true, json: async () => ({ items: [] }) }).mockResolvedValueOnce({ ok: false });
  expect(await getLatestAnnouncement()).toBeNull();
  expect(await getLatestAnnouncement()).toBeNull();
  fetchApi.mockRejectedValueOnce(new Error("down"));
  expect(await getLatestAnnouncement()).toBeNull();
});
