/**
 * Invite links: https://healallindia.com/signup?invite=HEAL-AB12CD
 *
 * The sign-up pages fill the code box from the link and leave it editable.
 * Nothing is sent until the person presses the button themselves.
 */
export const SIGNUP_ORIGIN = "https://healallindia.com";

const CODE_SHAPE = /^[A-Za-z0-9-]{5,20}$/;

/** The invite code in a page's query string (?invite= or ?code=), or "" if there's none that could be one. */
export function inviteFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  const raw = (params.get("invite") ?? params.get("code") ?? "").trim();
  return CODE_SHAPE.test(raw) ? raw : "";
}

/** The link that opens sign-up with this code filled in. */
export function inviteLink(code: string): string {
  return `${SIGNUP_ORIGIN}/signup?invite=${encodeURIComponent(code)}`;
}

/** A sign-up path that keeps the code, for moving between the Google and email forms. */
export function signupPath(path: "/signup" | "/signup/otp", code: string): string {
  const trimmed = code.trim();
  return CODE_SHAPE.test(trimmed) ? `${path}?invite=${encodeURIComponent(trimmed)}` : path;
}
