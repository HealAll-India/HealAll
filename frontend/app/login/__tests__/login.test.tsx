import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, UNREACHABLE_MESSAGE } from "@/lib/api/client";
import type { UserInfo } from "@/lib/types/api";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@react-oauth/google", () => ({ GoogleLogin: () => null }));

const auth = vi.hoisted(() => ({
  resendOtp: vi.fn(),
  login: vi.fn(),
  getGoogleNonce: vi.fn(),
  googleLogin: vi.fn(),
}));
vi.mock("@/lib/api/auth", () => auth);

import LoginPage from "@/app/login/page";

const USER = { id: "u1", name: "Priya Sharma" } as UserInfo;

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  auth.getGoogleNonce.mockResolvedValue({ nonce: "n" });
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

function typeIdentifier(value: string) {
  fireEvent.change(screen.getByLabelText(/mobile number or email/i), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: /send code/i }));
}

describe("LoginPage with text codes on", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_PHONE_CODES", "on");
  });

  it("asks for the number first, then the code, and signs in", async () => {
    auth.resendOtp.mockResolvedValue({ message: "sent" });
    auth.login.mockResolvedValue({ access_token: "t", token_type: "bearer", expires_in: 900, user: USER });
    render(<LoginPage />);

    typeIdentifier("98765 43210");
    expect(await screen.findByText(/sent it a 6-digit code/i)).toBeTruthy();
    expect(auth.resendOtp).toHaveBeenCalledWith({ phone_or_email: "98765 43210" });

    fireEvent.change(screen.getByLabelText(/6-digit code/i), { target: { value: "12 34 56" } });
    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(auth.login).toHaveBeenCalledWith({ phone_or_email: "98765 43210", otp_code: "123456" });
  });

  it("checks the identifier before calling the API", () => {
    render(<LoginPage />);
    typeIdentifier("12345");
    expect(screen.getByRole("alert").textContent).toMatch(/10-digit mobile number/i);
    expect(auth.resendOtp).not.toHaveBeenCalled();
  });

  it("explains an unknown account instead of 'User not found'", async () => {
    auth.resendOtp.mockResolvedValue({ message: "sent" });
    auth.login.mockRejectedValue(new ApiError("User not found", 404));
    render(<LoginPage />);

    typeIdentifier("priya@example.com");
    fireEvent.change(await screen.findByLabelText(/6-digit code/i), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/no healall account uses priya@example.com/i);
  });

  it("says plainly when HealAll can't be reached", async () => {
    auth.resendOtp.mockRejectedValue(new ApiError(UNREACHABLE_MESSAGE, 0, "NETWORK_ERROR"));
    render(<LoginPage />);

    typeIdentifier("98765 43210");
    expect((await screen.findByRole("alert")).textContent).toBe(UNREACHABLE_MESSAGE);
    expect(screen.getByLabelText(/mobile number or email/i)).toBeTruthy();
  });

  it("clears the old code and refocuses the code field after a resend", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      auth.resendOtp.mockResolvedValue({ message: "sent" });
      render(<LoginPage />);

      typeIdentifier("98765 43210");
      const codeField = (await screen.findByLabelText(/6-digit code/i)) as HTMLInputElement;
      fireEvent.change(codeField, { target: { value: "111111" } });
      expect(screen.getByRole("button", { name: /resend code in/i })).toHaveProperty("disabled", true);

      // The countdown re-arms a 1s timer after each render, so step through it.
      for (let s = 0; s < 30; s++) await act(() => vi.advanceTimersByTimeAsync(1_000));
      fireEvent.click(screen.getByRole("button", { name: /^resend code$/i }));

      expect(await screen.findByText(/sent it a new 6-digit code/i)).toBeTruthy();
      expect(auth.resendOtp).toHaveBeenCalledTimes(2);
      expect(codeField.value).toBe("");
      expect(document.activeElement).toBe(codeField);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets the member change the number", async () => {
    auth.resendOtp.mockResolvedValue({ message: "sent" });
    render(<LoginPage />);

    typeIdentifier("98765 43210");
    fireEvent.click(await screen.findByRole("button", { name: /change/i }));
    expect(screen.getByLabelText(/mobile number or email/i)).toBeTruthy();
    expect(screen.queryByLabelText(/6-digit code/i)).toBeNull();
  });
});

describe("LoginPage while text codes are off", () => {
  function typeEmail(value: string) {
    fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: /send code/i }));
  }

  it("asks for an email, not a mobile number", () => {
    render(<LoginPage />);
    expect(screen.getByLabelText(/^email$/i)).toBeTruthy();
    expect(screen.queryByLabelText(/mobile number/i)).toBeNull();
    expect(screen.getByText(/one-time code by email/i)).toBeTruthy();
  });

  it("points a phone number to email or Google instead of sending a text", () => {
    render(<LoginPage />);
    typeEmail("+91 98765 43210");
    expect(screen.getByRole("alert").textContent).toMatch(/text message aren't working yet.*email.*google/i);
    expect(auth.resendOtp).not.toHaveBeenCalled();
  });

  it("doesn't claim a code went to an address that may have no account", async () => {
    auth.resendOtp.mockResolvedValue({ message: "sent" });
    render(<LoginPage />);
    typeEmail("new.person@example.com");
    expect(await screen.findByText(/if a healall account uses/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /join healall/i })).toHaveAttribute("href", "/signup");
    expect(auth.resendOtp).toHaveBeenCalledWith({ phone_or_email: "new.person@example.com" });
  });
});

describe("LoginPage social links", () => {
  it("shows Instagram and WhatsApp under the sign-in form", () => {
    render(<LoginPage />);
    expect(screen.getByRole("link", { name: "Instagram" }).getAttribute("href")).toBe("https://www.instagram.com/healallindia");
    expect(screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toBe("/community");
  });
});
