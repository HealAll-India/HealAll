import Link from "next/link";

/**
 * Required "I agree" box at the end of sign-up.
 *
 * Google Play's User Generated Content policy asks that people accept the
 * app's terms before they can post. The links open in a new tab so the
 * half-filled form isn't lost.
 */
export function TermsConsent() {
  return (
    <label className="auth-check auth-check--consent">
      <input type="checkbox" name="accept_terms" required />
      <span>
        I&apos;m 18 or over and I agree to the{" "}
        <Link href="/terms" target="_blank" rel="noopener">Terms</Link> and{" "}
        <Link href="/#community-guidelines" target="_blank" rel="noopener">Community guidelines</Link>.
      </span>
    </label>
  );
}
