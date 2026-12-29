import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useWhatsAppStore } from "@/lib/stores/whatsapp-store";
import type { UserInfo } from "@/lib/types/api";

const push = vi.fn();
const router = { push, replace: vi.fn() };
let pathname = "/feed";
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => pathname }));
vi.mock("next/image", () => ({ default: () => null }));

const api = vi.hoisted(() => ({
  getWhatsAppConfig: vi.fn(),
  startWhatsApp: vi.fn(),
  getWhatsAppState: vi.fn(),
  signInWithWhatsApp: vi.fn(),
  linkWhatsApp: vi.fn(),
  unlinkWhatsApp: vi.fn(),
  whatsAppNotMe: vi.fn(),
}));
vi.mock("@/lib/api/whatsapp", () => api);

import { WhatsAppButton } from "@/components/auth/whatsapp-button";
import { WhatsAppFlow } from "@/components/auth/whatsapp-flow";
import { WhatsAppLinkPrompt } from "@/components/auth/whatsapp-link-prompt";
import { WhatsAppTest } from "@/components/auth/whatsapp-test";
import { WhatsAppNotMe } from "@/components/auth/whatsapp-not-me";
import { WhatsAppCard } from "@/components/profile/whatsapp-card";

const PRIYA = { id: "u1", name: "Priya Sharma" } as UserInfo;
const STARTED = { text: "Let me in.\n\nCode: AAAA-BBBB-CCCC-DDDD", link: "https://wa.me/919000099999?text=x", expires_in: 600 };

beforeEach(() => {
  vi.clearAllMocks();
  pathname = "/feed";
  sessionStorage.clear();
  localStorage.clear();
  useWhatsAppStore.setState({ message: null, proven: null });
  useAuthStore.setState({ accessToken: null, user: null });
  api.getWhatsAppConfig.mockResolvedValue({ enabled: true });
  api.startWhatsApp.mockResolvedValue(STARTED);
  api.getWhatsAppState.mockResolvedValue({ state: "waiting" });
});
afterEach(() => vi.useRealTimers());

async function openWhatsApp() {
  const link = await screen.findByRole("link", { name: "Open WhatsApp" });
  await act(async () => { fireEvent.click(link); });
  return link;
}

describe("WhatsAppButton", () => {
  it("shows only while the team has it on", async () => {
    render(<WhatsAppButton />);
    expect((await screen.findByRole("link", { name: /continue with whatsapp/i })).getAttribute("href")).toBe("/whatsapp");
  });

  it.each([{ enabled: false }, null])("stays hidden when off or unknown", async (config) => {
    if (config) api.getWhatsAppConfig.mockResolvedValue(config);
    else api.getWhatsAppConfig.mockRejectedValue(new ApiError("down", 0));
    const { container } = render(<WhatsAppButton />);
    await act(async () => {});
    expect(container.innerHTML).toBe("");
  });
});

describe("the team's test", () => {
  beforeEach(() => api.getWhatsAppConfig.mockResolvedValue({ enabled: false, trial: true }));

  it("offers nothing to other browsers", async () => {
    const { container } = render(<WhatsAppButton />);
    await act(async () => {});
    expect(container.innerHTML).toBe("");
  });

  it("shows the button in a browser that joined, until it leaves or the test ends", async () => {
    const page = render(<WhatsAppTest />);
    fireEvent.click(screen.getByRole("button", { name: "Show the button here" }));
    expect(screen.getByRole("link", { name: "Go to sign in" })).toBeTruthy();
    const button = render(<WhatsAppButton />);
    expect(await screen.findByRole("link", { name: /continue with whatsapp/i })).toBeTruthy();
    button.unmount();

    api.getWhatsAppConfig.mockResolvedValue({ enabled: false, trial: false });
    const ended = render(<WhatsAppButton />);
    await act(async () => {});
    expect(ended.container.innerHTML).toBe("");
    ended.unmount();

    api.getWhatsAppConfig.mockResolvedValue({ enabled: false, trial: true });
    fireEvent.click(screen.getByRole("button", { name: "Hide it here" }));
    page.unmount();
    const left = render(<WhatsAppButton />);
    await act(async () => {});
    expect(left.container.innerHTML).toBe("");
  });
});

describe("WhatsAppFlow", () => {
  it("shows the message, and asks the server only once WhatsApp was opened", async () => {
    render(<WhatsAppFlow />);
    const link = await screen.findByRole("link", { name: "Open WhatsApp" });
    expect(link.getAttribute("href")).toBe(STARTED.link);
    expect(screen.getByText(/AAAA-BBBB-CCCC-DDDD/)).toBeTruthy();
    expect(api.getWhatsAppState).not.toHaveBeenCalled();
    await openWhatsApp();
    expect(api.getWhatsAppState).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/waiting for your message/i)).toBeTruthy();
  });

  it("signs in a member whose WhatsApp is linked", async () => {
    api.getWhatsAppState.mockResolvedValue({ state: "proven" });
    api.signInWithWhatsApp.mockResolvedValue({ result: "signed_in", session: { access_token: "t", user: PRIYA } });
    render(<WhatsAppFlow />);
    await openWhatsApp();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(useAuthStore.getState().user).toEqual(PRIYA);
    expect(api.startWhatsApp).toHaveBeenCalledTimes(1);
    expect(api.linkWhatsApp).not.toHaveBeenCalled();
  });

  it("offers joining and signing in when no account uses the number", async () => {
    api.getWhatsAppState.mockResolvedValue({ state: "proven" });
    api.signInWithWhatsApp.mockResolvedValue({ result: "no_account", phone: "+919000011111" });
    render(<WhatsAppFlow />);
    await openWhatsApp();
    expect(await screen.findByRole("link", { name: /join healall/i })).toHaveAttribute("href", "/signup");
    expect(screen.getByRole("link", { name: /already have an account/i })).toHaveAttribute("href", "/login");
    expect(useWhatsAppStore.getState().proven?.phone).toBe("+919000011111");
  });

  it("forgets an earlier problem once the right message arrives", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.getWhatsAppState.mockResolvedValueOnce({ state: "changed" }).mockResolvedValue({ state: "proven" });
    api.signInWithWhatsApp.mockResolvedValue({ result: "no_account", phone: "+919000011111" });
    render(<WhatsAppFlow />);
    await openWhatsApp();
    expect(await screen.findByRole("alert")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    expect(await screen.findByText(/your number is confirmed/i)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is kind about a hidden number", async () => {
    api.getWhatsAppState.mockResolvedValue({ state: "proven" });
    api.signInWithWhatsApp.mockResolvedValue({ result: "number_hidden" });
    render(<WhatsAppFlow />);
    await openWhatsApp();
    expect(await screen.findByText(/we couldn't see your number/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /sign in with google or email/i })).toHaveAttribute("href", "/login");
  });

  it.each([
    ["changed", /words were changed/i],
    ["forwarded", /was forwarded/i],
    ["too_many", /too many times/i],
  ])("explains a message that was %s and keeps the button", async (state, text) => {
    api.getWhatsAppState.mockResolvedValue({ state });
    render(<WhatsAppFlow />);
    await openWhatsApp();
    expect((await screen.findByRole("alert")).textContent).toMatch(text);
    expect(screen.getByRole("link", { name: "Open WhatsApp again" })).toBeTruthy();
  });

  it("offers a new message when the old one ran out", async () => {
    api.getWhatsAppState.mockResolvedValue({ state: "expired" });
    render(<WhatsAppFlow />);
    await openWhatsApp();
    fireEvent.click(await screen.findByRole("button", { name: /get a new message/i }));
    expect(await screen.findByRole("link", { name: "Open WhatsApp" })).toBeTruthy();
    expect(api.startWhatsApp).toHaveBeenCalledTimes(2);
  });

  it("carries on with the same message after the phone dropped the page", async () => {
    useWhatsAppStore.setState({ message: { ...STARTED, until: Date.now() + 60_000, userId: null, opened: true } });
    render(<WhatsAppFlow />);
    await waitFor(() => expect(api.getWhatsAppState).toHaveBeenCalled());
    expect(api.startWhatsApp).not.toHaveBeenCalled();
  });

  it("doesn't ask the server while the page is hidden", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<WhatsAppFlow />);
    await openWhatsApp();
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(api.getWhatsAppState).toHaveBeenCalledTimes(1);
    hidden.mockReturnValue("visible");
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(api.getWhatsAppState).toHaveBeenCalledTimes(2);
    hidden.mockRestore();
  });

  it("links the account of someone signed in", async () => {
    useAuthStore.setState({ accessToken: "t", user: PRIYA });
    api.getWhatsAppState.mockResolvedValue({ state: "proven" });
    api.linkWhatsApp.mockResolvedValue({ whatsapp_phone: "+919000011111" });
    render(<WhatsAppFlow />);
    await openWhatsApp();
    expect(await screen.findByText(/whatsapp is set up/i)).toBeTruthy();
    expect(api.startWhatsApp).toHaveBeenCalledWith("t");
    expect(api.linkWhatsApp).toHaveBeenCalledWith("t");
    expect(api.signInWithWhatsApp).not.toHaveBeenCalled();
  });

  it("says why when it can't start", async () => {
    api.startWhatsApp.mockRejectedValue(new ApiError("Sign-in by WhatsApp isn't available right now.", 404));
    render(<WhatsAppFlow />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/isn't available/i);
    expect(screen.getByRole("link", { name: /sign in with google or email/i })).toBeTruthy();
  });
});

describe("WhatsAppLinkPrompt", () => {
  beforeEach(() => {
    useWhatsAppStore.setState({ proven: { phone: "+919000011111", until: Date.now() + 60_000 } });
  });

  it("links only after a yes, naming the number and the account", async () => {
    useAuthStore.setState({ accessToken: "t", user: PRIYA });
    api.linkWhatsApp.mockResolvedValue({ whatsapp_phone: "+919000011111" });
    render(<WhatsAppLinkPrompt />);
    expect(screen.getByLabelText("WhatsApp sign-in").textContent).toMatch(/\+919000011111.*Priya Sharma/);
    expect(api.linkWhatsApp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /both are mine/i }));
    expect(await screen.findByText(/you can sign in with whatsapp from now on/i)).toBeTruthy();
    expect(useWhatsAppStore.getState().proven).toBeNull();
  });

  it("forgets the number after a no", () => {
    useAuthStore.setState({ accessToken: "t", user: PRIYA });
    const { container } = render(<WhatsAppLinkPrompt />);
    fireEvent.click(screen.getByRole("button", { name: "No" }));
    expect(container.innerHTML).toBe("");
    expect(api.linkWhatsApp).not.toHaveBeenCalled();
  });

  it("stays away from visitors and from an old number", async () => {
    const { container } = render(<WhatsAppLinkPrompt />);
    expect(container.innerHTML).toBe("");
    await act(async () => {
      useAuthStore.setState({ accessToken: "t", user: PRIYA });
      useWhatsAppStore.setState({ proven: { phone: "+919000011111", until: Date.now() - 1 } });
    });
    await waitFor(() => expect(container.innerHTML).toBe(""));
  });
});

describe("WhatsAppCard", () => {
  const card = (props: Partial<Parameters<typeof WhatsAppCard>[0]>) => (
    <WhatsAppCard token="t" roles={["helper"]} linked={false} phone={null} onUnlinked={() => {}} {...props} />
  );

  it("offers setting it up, but not to the team", async () => {
    const { unmount } = render(card({}));
    expect(await screen.findByRole("link", { name: /set up whatsapp/i })).toHaveAttribute("href", "/whatsapp");
    unmount();
    const { container } = render(card({ roles: ["helper", "admin"] }));
    await act(async () => {});
    expect(container.innerHTML).toBe("");
  });

  it("can stop it even after the team switched it off", async () => {
    api.getWhatsAppConfig.mockResolvedValue({ enabled: false });
    api.unlinkWhatsApp.mockResolvedValue(undefined);
    const onUnlinked = vi.fn();
    render(card({ linked: true, phone: "+919000011111", onUnlinked }));
    fireEvent.click(screen.getByRole("button", { name: /stop using whatsapp/i }));
    await waitFor(() => expect(onUnlinked).toHaveBeenCalled());
  });
});

describe("WhatsAppNotMe", () => {
  it("waits for a press, then sends the token from the link and signs out here", async () => {
    window.location.hash = "#token-from-the-email";
    useAuthStore.setState({ accessToken: "t", user: PRIYA });
    api.whatsAppNotMe.mockResolvedValue(undefined);
    render(<WhatsAppNotMe />);
    expect(api.whatsAppNotMe).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /sign out everywhere/i }));
    expect(await screen.findByText(/safe again/i)).toBeTruthy();
    expect(api.whatsAppNotMe).toHaveBeenCalledWith("token-from-the-email");
    expect(useAuthStore.getState().accessToken).toBeNull();
  });
});
