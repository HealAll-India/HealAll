/**
 * Indian mobile numbers as the API stores them: "+91" and 10 digits.
 *
 * Members type them many ways: "98765 43210", "098765-43210",
 * "91 98765 43210", "+91 98765 43210", "0091 98765 43210". The API
 * accepts only the strict form, so every form that sends a phone number
 * goes through here first.
 */
export function toIndianMobile(raw: string): string | null {
  const compact = raw.trim().replace(/[\s\-().]/g, "");
  const match = compact.match(/^(?:\+91|0091|91|0)?(\d{10})$/);
  return match ? `+91${match[1]}` : null;
}

export const PHONE_HINT = "Your 10-digit Indian mobile number. +91 or 0 in front is fine.";
export const PHONE_ERROR = "Enter a 10-digit Indian mobile number, for example 98765 43210.";

/**
 * Text-message sign-in codes need an approved SMS template, so they're off
 * until NEXT_PUBLIC_PHONE_CODES is "on". Sign-up still collects a number.
 */
export function phoneCodesEnabled(): boolean {
  return process.env.NEXT_PUBLIC_PHONE_CODES === "on";
}

/** Adds a next step to the API's invite-code errors. */
export function inviteErrorText(message: string): string {
  if (!/^invite code/i.test(message)) return message;
  return `${message}. Check the code, or ask the HealAll team for a new one at hello@healallindia.com.`;
}
