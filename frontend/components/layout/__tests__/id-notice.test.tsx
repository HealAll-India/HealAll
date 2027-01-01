import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IdentityCheck, IdentityStatus } from "@/lib/api/identity";
import { ID_NOTICE } from "@/lib/data/id-notice";
import { useAuthStore } from "@/lib/stores/auth-store";

const api = vi.hoisted(() => ({ getIdentityStatus: vi.fn() }));
vi.mock("@/lib/api/identity", () => api);

import { IdNotice } from "../id-notice";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-30T10:00:00Z");
type Props = React.ComponentProps<typeof IdNotice>;
const PROPS: Props = { unread: 0, verificationLevel: 1, pathname: "/feed", hidden: false };

function answer(check: IdentityCheck["status"] | null, extra: Partial<IdentityStatus> = {}) {
  api.getIdentityStatus.mockResolvedValue({
    enabled: true,
    aadhaar_available: true,
    consent_version: "v",
    verification_level: 1,
    check: check && { id_type: "pan", status: check, last4: null, reject_reason: null, consented_at: "", decided_at: null },
    ...extra,
  });
}

async function show(props: Partial<Props> = {}) {
  let view!: ReturnType<typeof render>;
  await act(async () => void (view = render(<IdNotice {...PROPS} {...props} />)));
  return { change: (next: Partial<Props>) => act(async () => view.rerender(<IdNotice {...PROPS} {...next} />)), ...view };
}

const notice = () => screen.queryByRole("region", { name: "ID check" });
const close = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: "Close for now" })));

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  useAuthStore.setState({ accessToken: "t" });
});

afterEach(() => {
  vi.useRealTimers();
  useAuthStore.setState({ accessToken: null });
});

describe("who sees it", () => {
  it("invites a member with no check, says asking for help never needs an ID and leads to the ID page", async () => {
    answer(null);
    await show();
    expect(notice()).toHaveTextContent(ID_NOTICE.invite.title);
    expect(notice()).toHaveTextContent("Asking for help never needs an ID");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/verify-id");
  });

  it("says a refused member can try again", async () => {
    answer("rejected");
    await show();
    expect(notice()).toHaveTextContent(ID_NOTICE.retry.title);
  });

  it.each(["pending", "approved"] as const)("stays away when the check is %s", async (status) => {
    answer(status);
    await show();
    expect(notice()).toBeNull();
  });

  it("stays away while ID checks are off, absent or failing", async () => {
    answer(null, { enabled: false });
    (await show()).unmount();
    api.getIdentityStatus.mockResolvedValue(null);
    (await show()).unmount();
    api.getIdentityStatus.mockRejectedValue(new Error("offline"));
    await show();
    expect(notice()).toBeNull();
  });

  it("doesn't even ask for a verified member", async () => {
    await show({ verificationLevel: 2 });
    expect(api.getIdentityStatus).not.toHaveBeenCalled();
  });
});

describe("announcements go first", () => {
  it("waits for the count, and gives up the rest of a visit that had news", async () => {
    answer(null);
    const { change } = await show({ unread: null });
    expect(notice()).toBeNull();
    await change({ unread: 1 });
    await change({ unread: 0 });
    expect(notice()).toBeNull();
    expect(api.getIdentityStatus).not.toHaveBeenCalled();
  });
});

describe("closing it", () => {
  it("rests for 14 days, then comes back", async () => {
    answer(null);
    const first = await show();
    await close();
    expect(notice()).toBeNull();
    first.unmount();

    vi.setSystemTime(NOW.getTime() + 14 * DAY - 1);
    (await show()).unmount();
    expect(api.getIdentityStatus).toHaveBeenCalledTimes(1);

    vi.setSystemTime(NOW.getTime() + 14 * DAY);
    await show();
    expect(notice()).not.toBeNull();
  });
});

describe("where it shows", () => {
  it("stays off hidden screens and the ID page, and asks again after that page", async () => {
    answer(null);
    const { change } = await show({ hidden: true });
    expect(notice()).toBeNull();
    await change({ pathname: "/verify-id" });
    expect(notice()).toBeNull();
    answer("pending");
    await change({ pathname: "/feed" });
    expect(api.getIdentityStatus).toHaveBeenCalledTimes(2);
    expect(notice()).toBeNull();
  });
});
