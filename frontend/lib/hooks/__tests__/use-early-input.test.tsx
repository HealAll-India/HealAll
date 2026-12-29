import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

const signup = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/auth", () => ({ signup, getGoogleNonce: () => new Promise(() => {}) }));
vi.mock("@/lib/api/signup-mode", () => ({ getPublicSignupMode: async () => ({ invite_required: true }) }));
vi.mock("@react-oauth/google", () => ({ GoogleLogin: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

import LoginPage from "@/app/login/page";
import OtpSignupPage from "@/app/signup/otp/page";
import VerifyOtpPage from "@/app/verify-otp/page";

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

/** The page as the server sends it. Fill it in, then call the function it returns to start it. */
function serve(page: ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  container.innerHTML = renderToString(page);
  return () => act(async () => { root = hydrateRoot(container, page); });
}

const field = (name: string | RegExp) => screen.getByLabelText<HTMLInputElement>(name);

it("keeps what was filled in before the page's scripts loaded", async () => {
  signup.mockResolvedValue({ message: "Sent" });
  const start = serve(<OtpSignupPage />);

  // Too early to send: without scripts the browser would reload the page and lose it all.
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Create account" }).disabled).toBe(true);
  field("Invite code").value = "HEAL-ABC123";
  field("Full name").value = "Asha Patil";
  field("Email").value = "asha@example.com";
  field(/^state/i).value = "MH";
  field(/^age range/i).value = "35-44";
  field("Offer help to others").checked = true;
  field(/18 or over/i).checked = true;

  await start();
  fireEvent.change(field(/^mobile number/i), { target: { value: "98765 43210" } });
  fireEvent.change(field(/^city/i), { target: { value: "Pune" } });
  expect(field("Full name").value).toBe("Asha Patil");
  expect(field(/18 or over/i).checked).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  await waitFor(() => expect(signup).toHaveBeenCalledTimes(1));
  expect(signup).toHaveBeenCalledWith({
    invite_code: "HEAL-ABC123",
    name: "Asha Patil",
    email: "asha@example.com",
    phone: "+919876543210",
    city: "Pune, Maharashtra",
    age_range: "35-44",
    roles: ["help_seeker", "helper"],
  });
});

it("leaves the field someone is typing in alone", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const start = serve(<LoginPage />);
  const id = field("Email");
  id.focus();
  id.value = "ashagmail.com";
  // Writing to it would move the caret, and make an Android keyboard add the word again.
  const written = vi.spyOn(HTMLInputElement.prototype, "value", "set");
  await start();
  expect(written).not.toHaveBeenCalled();
  written.mockRestore();
  expect(document.activeElement).toBe(id);
  fireEvent.change(id, { target: { value: "asha@gmail.com" } });
  expect(id.value).toBe("asha@gmail.com");
  vi.unstubAllGlobals();
});

it("keeps the digits typed so far and moves on to the next box", async () => {
  const start = serve(<VerifyOtpPage />);
  const boxes = screen.getAllByRole<HTMLInputElement>("textbox");
  boxes.slice(0, 3).forEach((box, i) => { box.value = String(i + 1); });
  boxes[2].focus();
  await start();
  expect(document.activeElement).toBe(boxes[3]);
  [4, 5, 6].forEach((digit, i) => fireEvent.change(boxes[i + 3], { target: { value: String(digit) } }));
  expect(boxes.map((box) => box.value).join("")).toBe("123456");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Verify" }).disabled).toBe(false);
});
