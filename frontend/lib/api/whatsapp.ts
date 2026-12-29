import { apiDelete, apiGet, apiPost } from "@/lib/api/client";
import type { TokenResponse } from "@/lib/types/api";

export type WhatsAppState = "waiting" | "proven" | "expired" | "changed" | "forwarded" | "too_many";

export interface WhatsAppStarted {
  /** The message to send, exactly as it must arrive. */
  text: string;
  /** Opens WhatsApp with the message typed in. */
  link: string;
  /** Seconds. */
  expires_in: number;
}

export type WhatsAppSignIn =
  | { result: "signed_in"; session: TokenResponse }
  | { result: "no_account"; phone: string }
  | { result: "number_hidden" };

/** `trial`: on, but shown only in browsers that opened /whatsapp-test. */
export function getWhatsAppConfig() {
  return apiGet<{ enabled: boolean; trial?: boolean }>("/v1/auth/whatsapp/config");
}

/** Signed in (with `token`), the message links that account; signed out, it signs in. */
export function startWhatsApp(token?: string) {
  return apiPost<WhatsAppStarted>("/v1/auth/whatsapp/start", { token });
}

export function getWhatsAppState() {
  return apiGet<{ state: WhatsAppState }>("/v1/auth/whatsapp/state");
}

export function signInWithWhatsApp() {
  return apiPost<WhatsAppSignIn>("/v1/auth/whatsapp/sign-in");
}

/** Lets the WhatsApp proven in this browser sign in to this account. */
export function linkWhatsApp(token: string) {
  return apiPost<{ whatsapp_phone: string | null }>("/v1/auth/whatsapp/link", { token });
}

export function unlinkWhatsApp(token: string) {
  return apiDelete<void>("/v1/auth/whatsapp/link", { token });
}

/** From the "This wasn't me" button in our emails. */
export function whatsAppNotMe(emailToken: string) {
  return apiPost<void>("/v1/auth/whatsapp/not-me", { data: { token: emailToken } });
}
