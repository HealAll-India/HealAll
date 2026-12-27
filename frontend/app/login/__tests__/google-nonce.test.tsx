import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import type { UserInfo } from "@/lib/types/api";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

// Like the real button, this one reads its nonce once, when it first mounts.
const mounts = vi.hoisted(() => [] as Array<string | undefined>);
vi.mock("@react-oauth/google", () => ({
  GoogleLogin: ({ nonce, onSuccess }: { nonce?: string; onSuccess: (r: { credential: string }) => void }) => {
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { mounts.push(nonce); }, []);
    return <button type="button" onClick={() => onSuccess({ credential: "id-token" })}>Google</button>;
  },
}));

const auth = vi.hoisted(() => ({
  resendOtp: vi.fn(),
  login: vi.fn(),
  getGoogleNonce: vi.fn(),
  googleLogin: vi.fn(),
}));
vi.mock("@/lib/api/auth", () => auth);

import LoginPage from "@/app/login/page";

const USER = { id: "u1", name: "Priya Sharma" } as UserInfo;

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.clearAllMocks();
  mounts.length = 0;
  globalThis.ResizeObserver = class {
    constructor(private cb: ResizeObserverCallback) {}
    observe() { this.cb([], this as unknown as ResizeObserver); }
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 320 } as DOMRect);
});

describe("Google sign-in nonce", () => {
  it("waits for a slow nonce and builds the button with it", async () => {
    const slow = deferred<{ nonce: string }>();
    auth.getGoogleNonce.mockReturnValue(slow.promise);
    auth.googleLogin.mockResolvedValue({ access_token: "t", token_type: "bearer", expires_in: 900, user: USER });
    render(<LoginPage />);

    expect(screen.queryByRole("button", { name: "Google" })).toBeNull();
    await act(async () => slow.resolve({ nonce: "late" }));

    fireEvent.click(await screen.findByRole("button", { name: "Google" }));
    await waitFor(() => expect(auth.googleLogin).toHaveBeenCalledWith({ id_token: "id-token", nonce: "late" }));
    expect(mounts).toEqual(["late"]);
  });

  it("still offers Google when the nonce request fails, without a nonce", async () => {
    auth.getGoogleNonce.mockRejectedValue(new Error("down"));
    auth.googleLogin.mockResolvedValue({ access_token: "t", token_type: "bearer", expires_in: 900, user: USER });
    render(<LoginPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Google" }));
    await waitFor(() => expect(auth.googleLogin).toHaveBeenCalledWith({ id_token: "id-token", nonce: undefined }));
  });

  it("gets a new nonce and a new button after a failed sign-in, in plain words", async () => {
    auth.getGoogleNonce.mockResolvedValueOnce({ nonce: "first" }).mockResolvedValueOnce({ nonce: "second" });
    auth.googleLogin.mockRejectedValueOnce(new ApiError("Google token nonce mismatch", 401));
    render(<LoginPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Google" }));
    expect(await screen.findByText(/didn't finish\. Please tap the Google button again/i)).toBeTruthy();
    expect(screen.queryByText(/nonce/i)).toBeNull();

    await waitFor(() => expect(mounts).toEqual(["first", "second"]));
    auth.googleLogin.mockResolvedValueOnce({ access_token: "t", token_type: "bearer", expires_in: 900, user: USER });
    fireEvent.click(screen.getByRole("button", { name: "Google" }));
    await waitFor(() => expect(auth.googleLogin).toHaveBeenLastCalledWith({ id_token: "id-token", nonce: "second" }));
    expect(push).toHaveBeenCalledWith("/feed");
  });
});
