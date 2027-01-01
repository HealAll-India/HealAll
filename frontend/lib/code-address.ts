/**
 * The email address a sign-up code just went to, for the page that asks for
 * the code. It stays in this tab. In a link it would also end up in the
 * browser's history and the host's request log.
 */
const KEY = "healall-code-address";

let address = "";

export function rememberCodeAddress(email: string): void {
  address = email;
  try {
    // Phones often drop the page while the mail app is open, so it has to survive a reload.
    sessionStorage.setItem(KEY, email);
  } catch {
    // Storage is blocked: it lasts until a reload.
  }
}

export function codeAddress(): string {
  try {
    return sessionStorage.getItem(KEY) ?? address;
  } catch {
    return address;
  }
}
