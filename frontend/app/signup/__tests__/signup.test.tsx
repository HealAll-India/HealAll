import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

const CREDENTIAL = `x.${btoa(JSON.stringify({ email: "asha@example.com", name: "Asha Rao" }))}.x`;
vi.mock("@react-oauth/google", () => ({
  GoogleLogin: ({ onSuccess }: { onSuccess: (r: { credential: string }) => void }) => (
    <button type="button" onClick={() => onSuccess({ credential: CREDENTIAL })}>Google</button>
  ),
}));
vi.mock("@/components/ui/india-location-picker", () => ({
  IndiaLocationPicker: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="City" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

vi.mock("@/components/auth/bot-check", () => ({
  BotCheck: ({ onToken }: { onToken: (t: string) => void }) => (
    <button type="button" onClick={() => onToken("person")}>Bot check</button>
  ),
}));

const auth = vi.hoisted(() => ({ signup: vi.fn(), googleSignup: vi.fn(), getGoogleNonce: vi.fn(), verifyOtp: vi.fn() }));
vi.mock("@/lib/api/auth", () => auth);
const mode = vi.hoisted(() => ({ getPublicSignupMode: vi.fn() }));
vi.mock("@/lib/api/signup-mode", () => mode);

import SignupPage from "@/app/signup/page";
import OtpSignupPage from "@/app/signup/otp/page";
import VerifyOtpPage from "@/app/verify-otp/page";

beforeEach(() => {
  vi.clearAllMocks();
  auth.getGoogleNonce.mockResolvedValue({ nonce: "n1" });
  mode.getPublicSignupMode.mockResolvedValue({ invite_required: true });
  globalThis.ResizeObserver = class {
    constructor(private cb: ResizeObserverCallback) {}
    observe() { this.cb([], this as unknown as ResizeObserver); }
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 320 } as DOMRect);
});

const google = () => fireEvent.click(screen.getByRole("button", { name: "Google" }));

async function finishGoogleForm() {
  fireEvent.change(screen.getByLabelText(/^Mobile number/), { target: { value: "98765 43210" } });
  fireEvent.change(screen.getByLabelText("City"), { target: { value: "Pune" } });
  await act(async () => fireEvent.submit(screen.getByRole("button", { name: "Join HealAll" }).closest("form")!));
}

describe("Sign-up while HealAll is invite-only", () => {
  it("asks for a code before Google", async () => {
    await act(async () => render(<SignupPage />));
    expect(screen.getByLabelText("Invite code")).toBeInTheDocument();
    expect(screen.getByText(/invite-only/)).toBeInTheDocument();
    google();
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an invite code first");
  });

  it("still asks for a code when the API can't say", async () => {
    mode.getPublicSignupMode.mockRejectedValue(new Error("down"));
    await act(async () => render(<OtpSignupPage />));
    expect(screen.getByLabelText("Invite code")).toBeRequired();
  });
});

describe("Sign-up while it's open", () => {
  beforeEach(() => mode.getPublicSignupMode.mockResolvedValue({ invite_required: false }));

  it("lets people join with Google and no code", async () => {
    auth.googleSignup.mockResolvedValue({ access_token: "t", user: { id: "u1", name: "Asha Rao", roles: [] } });
    await act(async () => render(<SignupPage />));
    expect(screen.getByLabelText("Invite code (optional)")).toBeInTheDocument();
    expect(screen.queryByText(/invite-only/)).not.toBeInTheDocument();
    google();
    await finishGoogleForm();
    expect(auth.googleSignup.mock.calls[0][0].invite_code).toBeUndefined();
    expect(push).toHaveBeenCalledWith("/feed");
  });

  it("still sends a code someone was given", async () => {
    auth.googleSignup.mockResolvedValue({ access_token: "t", user: { id: "u1", name: "Asha Rao", roles: [] } });
    await act(async () => render(<SignupPage />));
    fireEvent.change(screen.getByLabelText("Invite code (optional)"), { target: { value: " HEAL-ABC123 " } });
    google();
    await finishGoogleForm();
    expect(auth.googleSignup.mock.calls[0][0].invite_code).toBe("HEAL-ABC123");
  });

  it("goes back to asking for a code if the team closed sign-up meanwhile", async () => {
    auth.googleSignup.mockRejectedValue(
      new ApiError("HealAll is invite-only right now. Enter your invite code to join.", 422, "VALIDATION_ERROR"),
    );
    await act(async () => render(<SignupPage />));
    google();
    mode.getPublicSignupMode.mockResolvedValue({ invite_required: true });
    await finishGoogleForm();
    expect(screen.getByLabelText("Invite code")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Enter your invite code");
  });

  it("doesn't require a code on the email form", async () => {
    await act(async () => render(<OtpSignupPage />));
    expect(screen.getByLabelText("Invite code (optional)")).not.toBeRequired();
  });
});

describe("The page that asks for the emailed code", () => {
  const enterCode = async () => {
    screen.getAllByRole("textbox").forEach((box, i) => fireEvent.change(box, { target: { value: String(i + 1) } }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Verify" })));
  };
  beforeEach(() => sessionStorage.clear());

  it("knows the address, which never shows up in a link", async () => {
    auth.signup.mockResolvedValue({ message: "Sent" });
    auth.verifyOtp.mockResolvedValue({ message: "Verified", access_token: "t", user: { id: "u1" } });
    const signup = await act(async () => render(<OtpSignupPage />));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "asha@example.com" } });
    fireEvent.change(screen.getByLabelText(/^Mobile number/), { target: { value: "98765 43210" } });
    await act(async () => fireEvent.submit(screen.getByLabelText("Email").closest("form")!));
    expect(push).toHaveBeenLastCalledWith("/verify-otp");
    signup.unmount();

    await act(async () => render(<VerifyOtpPage />));
    expect(screen.getByText("Enter the 6-digit code sent to asha@example.com")).toBeInTheDocument();
    await enterCode();
    expect(auth.verifyOtp).toHaveBeenCalledWith({ phone_or_email: "asha@example.com", otp_code: "123456" });
    expect(JSON.stringify(sessionStorage)).not.toContain("asha");
  });

  it("says what to do when it was opened by itself", async () => {
    await act(async () => render(<VerifyOtpPage />));
    await enterCode();
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Log in to get a new code" })).toHaveAttribute("href", "/login");
  });
});

describe("Bot check", () => {
  beforeEach(() => mode.getPublicSignupMode.mockResolvedValue({ invite_required: false, bot_check_site_key: "k" }));
  const create = () => screen.getByRole("button", { name: "Create account" });

  it("must pass before joining by email without a code, and is asked again after a refusal", async () => {
    auth.signup.mockRejectedValue(new ApiError("We couldn't check that you're a person. Please try again.", 422));
    await act(async () => render(<OtpSignupPage />));
    expect(create()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Bot check" }));
    expect(create()).toBeEnabled();
    fireEvent.change(screen.getByLabelText(/^Mobile number/), { target: { value: "98765 43210" } });
    await act(async () => fireEvent.submit(create().closest("form")!));
    expect(auth.signup.mock.calls[0][0].bot_check_token).toBe("person");
    expect(create()).toBeDisabled();
  });

  it("isn't shown to people with a code", async () => {
    await act(async () => render(<OtpSignupPage />));
    fireEvent.change(screen.getByLabelText("Invite code (optional)"), { target: { value: "HEAL-ABC123" } });
    expect(screen.queryByRole("button", { name: "Bot check" })).not.toBeInTheDocument();
    expect(create()).toBeEnabled();
  });

  it("goes with a Google sign-up too", async () => {
    auth.googleSignup.mockResolvedValue({ access_token: "t", user: { id: "u1", name: "Asha Rao", roles: [] } });
    await act(async () => render(<SignupPage />));
    google();
    fireEvent.click(screen.getByRole("button", { name: "Bot check" }));
    await finishGoogleForm();
    expect(auth.googleSignup.mock.calls[0][0].bot_check_token).toBe("person");
  });
});

describe("Invite links", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("fill in the code on the Google page, editable and not sent by themselves", async () => {
    window.history.replaceState(null, "", "/signup?invite=HEAL-AB12CD");
    await act(async () => render(<SignupPage />));
    const box = screen.getByLabelText("Invite code") as HTMLInputElement;
    expect(box.value).toBe("HEAL-AB12CD");
    fireEvent.change(box, { target: { value: "HEAL-ZZ99ZZ" } });
    expect(box.value).toBe("HEAL-ZZ99ZZ");
    expect(auth.signup).not.toHaveBeenCalled();
    expect(auth.googleSignup).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: /sign up with email/i })).toHaveAttribute("href", "/signup/otp?invite=HEAL-ZZ99ZZ");
  });

  it("fill in the code on the email page and keep it when switching to Google", async () => {
    window.history.replaceState(null, "", "/signup/otp?invite=HEAL-AB12CD");
    await act(async () => render(<OtpSignupPage />));
    expect((screen.getByLabelText(/^Invite code/) as HTMLInputElement).value).toBe("HEAL-AB12CD");
    expect(auth.signup).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: /use google instead/i })).toHaveAttribute("href", "/signup?invite=HEAL-AB12CD");
  });

  it("ignore anything that can't be a code", async () => {
    window.history.replaceState(null, "", "/signup?invite=%3Cscript%3E");
    await act(async () => render(<SignupPage />));
    expect((screen.getByLabelText("Invite code") as HTMLInputElement).value).toBe("");
  });
});
