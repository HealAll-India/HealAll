"use client";

import { GoogleLogin } from "@react-oauth/google";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft } from "lucide-react";

import { googleSignup } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useAuthRedirect } from "@/lib/hooks/use-auth-redirect";
import { useEarlyInput } from "@/lib/hooks/use-early-input";
import { ageRanges } from "@/lib/constants";
import { BotCheck } from "@/components/auth/bot-check";
import { inviteErrorText, PHONE_ERROR, PHONE_HINT, toIndianMobile } from "@/lib/phone";
import { WhatsAppButton } from "@/components/auth/whatsapp-button";
import { WhatsAppProvenNote } from "@/components/auth/whatsapp-proven-note";
import { MembersListNote } from "@/components/auth/members-list-note";
import { TermsConsent } from "@/components/auth/terms-consent";
import { googleErrorText, useGoogleNonce } from "@/lib/hooks/use-google-nonce";
import { useProvenWhatsApp } from "@/lib/hooks/use-proven-whatsapp";
import { useInviteRequired } from "@/lib/hooks/use-invite-required";
import { inviteFromSearch, signupPath } from "@/lib/invite-link";
import type { AgeRange, UserRole } from "@/lib/types/api";
import { IndiaLocationPicker } from "@/components/ui/india-location-picker";

type Step = "invite" | "phone";

interface GoogleData {
  id_token: string;
  email: string;
  name: string;
  nonce?: string;
}

export default function SignupPage() {
  const router = useRouter();
  const setSession = useAuthStore(s => s.setSession);

  useAuthRedirect();

  const googleBtnRef = useRef<HTMLDivElement>(null);
  const [googleBtnWidth, setGoogleBtnWidth] = useState<number | null>(null);
  // Server-issued single-use nonce. GIS embeds it in the ID token; the
  // backend verifies + consumes it to block replay. The button waits for it
  // and is keyed by it, and the same nonce is sent with the signup POST.
  const { ready: nonceReady, nonce: googleNonce, refresh: refreshNonce } = useGoogleNonce();

  const { required: inviteRequired, siteKey, recheck: recheckInvite } = useInviteRequired();

  useEffect(() => {
    const el = googleBtnRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const width = Math.floor(el.getBoundingClientRect().width);
      if (width > 0) {
        setGoogleBtnWidth(width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const [step, setStep]               = useState<Step>("invite");
  const [inviteCode, setInviteCode]   = useState("");
  const inviteRef = useEarlyInput<HTMLInputElement>((field) => setInviteCode(field.value));

  // An invite link fills in the code. It stays editable, and nothing is sent until they press on.
  useEffect(() => {
    const fromLink = inviteFromSearch(window.location.search);
    if (fromLink) setInviteCode((current) => current || fromLink);
  }, []);
  const [googleData, setGoogleData]   = useState<GoogleData | null>(null);

  // Phone-step fields
  const [typedPhone, setPhone]  = useState("");
  // Confirmed by WhatsApp a moment ago, so it isn't typed again. Sign-up takes Indian numbers.
  const provenPhone = toIndianMobile(useProvenWhatsApp() ?? "");
  const phone = provenPhone ?? typedPhone;
  const [city, setCity]         = useState("");
  const [ageRange, setAgeRange] = useState<AgeRange>("25-34");
  const [roles, setRoles]       = useState<Extract<UserRole, "help_seeker" | "helper">[]>(["help_seeker"]);

  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState<string | null>(null);

  // People with a code skip Cloudflare's bot check.
  const [botToken, setBotToken] = useState<string | null>(null);
  const [checkRound, setCheckRound] = useState(0);
  const needsBotCheck = siteKey !== null && !inviteRequired && !inviteCode.trim();

  function toggleRole(role: "help_seeker" | "helper", checked: boolean) {
    setRoles(prev => {
      const s = new Set(prev);
      checked ? s.add(role) : s.delete(role);
      return Array.from(s) as typeof roles;
    });
  }

  function handleGoogleSuccess(credential: string, nonce: string | null) {
    if (inviteRequired && !inviteCode.trim()) {
      setError("Enter an invite code first");
      return;
    }
    try {
      const payload = JSON.parse(atob(credential.split(".")[1]));
      setGoogleData({
        id_token: credential,
        email: payload.email ?? "",
        name: payload.name ?? "",
        nonce: nonce ?? undefined,
      });
      setError(null);
      setStep("phone");
    } catch {
      setError("Could not read Google account info. Please try again.");
    }
  }

  async function handlePhoneSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!googleData) return;
    if (roles.length === 0) { setError("Choose at least one role"); return; }

    setError(null);
    setLoading(true);
    try {
      // The API takes only +91 and 10 digits; this reads the usual forms.
      const normalizedPhone = toIndianMobile(phone);
      if (!normalizedPhone) {
        setError(PHONE_ERROR);
        setLoading(false);
        return;
      }

      const res = await googleSignup({
        invite_code: inviteCode.trim() || undefined,
        bot_check_token: needsBotCheck ? botToken ?? undefined : undefined,
        id_token: googleData.id_token,
        nonce: googleData.nonce,
        phone: normalizedPhone,
        city,
        age_range: ageRange,
        roles,
      });
      setSession(res.access_token, res.user);
      router.push("/feed");
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "";
      if (/nonce|session expired/i.test(message)) {
        // The server has used this Google sign-in; start it again.
        setGoogleData(null);
        setStep("invite");
        refreshNonce();
      } else if (/invite|a person/i.test(message)) {
        // The code or the bot check didn't work, or a code is needed again. The server has used
        // this Google sign-in, so go back to the first step.
        setGoogleData(null);
        setStep("invite");
        refreshNonce();
        recheckInvite();
      }
      setError(inviteErrorText(googleErrorText(message, "Signup failed. Please try again.")));
      // The check's token works once.
      setBotToken(null);
      setCheckRound((n) => n + 1);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-card">
        <Link href="/" className="auth-brand">
          <Image src="/heart-mark.png" alt="" width={36} height={36} />
          HealAll
        </Link>

        {step === "invite" && (
          <>
            <h1 className="auth-title">Join HealAll</h1>
            <p className="auth-subtitle">
              India&apos;s {inviteRequired ? "invite-only " : ""}mutual-aid community, for people 18 and over.
            </p>

            <WhatsAppProvenNote joining />

            <div className="auth-form">
              <label htmlFor="signup-invite">{inviteRequired ? "Invite code" : "Invite code (optional)"}</label>
              <input
                id="signup-invite"
                ref={inviteRef}
                value={inviteCode}
                onChange={e => { setInviteCode(e.target.value); setError(null); }}
                placeholder="HEAL-XXXXXX"
                autoCapitalize="characters"
                autoComplete="off"
                autoFocus={inviteRequired}
              />
              {inviteRequired ? (
                <p className="auth-hint">No code? Ask the HealAll team at <a href="mailto:hello@healallindia.com">hello@healallindia.com</a>.</p>
              ) : (
                <p className="auth-hint">Without a code you can look around and ask for help. You need one to comment, chat and help others. You can add it later.</p>
              )}
            </div>

            <div ref={googleBtnRef} className="auth-google auth-google--stacked">
              {googleBtnWidth && nonceReady ? (
                <GoogleLogin
                  key={googleNonce ?? "no-nonce"}
                  onSuccess={cr => cr.credential && handleGoogleSuccess(cr.credential, googleNonce)}
                  onError={() => setError("Google sign-in failed. Please try again.")}
                  text="continue_with"
                  shape="rectangular"
                  theme="outline"
                  width={googleBtnWidth}
                  nonce={googleNonce ?? undefined}
                />
              ) : (
                <div className="google-btn-placeholder" />
              )}
              <span className="auth-hint">Google shares your name and email with HealAll.</span>
            </div>

            <p className="auth-divider">or</p>
            <WhatsAppButton />
            <Link href={signupPath("/signup/otp", inviteCode)} className="btn-ghost btn-block">Sign up with email and a one-time code</Link>
          </>
        )}

        {step === "phone" && googleData && (
          <>
            <h1 className="auth-title">Almost there</h1>
            <div className="notice notice--success">
              <Check size={18} aria-hidden="true" />
              <p>Signed in as <strong>{googleData.name}</strong> ({googleData.email})</p>
            </div>

            <form className="auth-form auth-form--roomy" onSubmit={handlePhoneSubmit}>
              <label>
                Mobile number
                <input
                  value={phone}
                  readOnly={provenPhone !== null}
                  onChange={e => setPhone(e.target.value)}
                  placeholder="98765 43210"
                  inputMode="tel"
                  autoComplete="tel-national"
                  required
                />
                <span className="auth-hint">{provenPhone ? "Confirmed by WhatsApp." : PHONE_HINT}</span>
              </label>
              <IndiaLocationPicker value={city} onChange={setCity} required />

              <label>
                Age range
                <select value={ageRange} onChange={e => setAgeRange(e.target.value as AgeRange)}>
                  {ageRanges.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
                <span className="auth-hint">HealAll is for people 18 and over.</span>
              </label>

              <fieldset className="auth-roles">
                <legend>I want to</legend>
                <label className="auth-check">
                  <input type="checkbox" checked={roles.includes("help_seeker")} onChange={e => toggleRole("help_seeker", e.target.checked)} />
                  Ask the community for help
                </label>
                <label className="auth-check">
                  <input type="checkbox" checked={roles.includes("helper")} onChange={e => toggleRole("helper", e.target.checked)} />
                  Offer help to others
                </label>
              </fieldset>

              <MembersListNote />
              <TermsConsent />

              {needsBotCheck && siteKey ? (
                <BotCheck key={checkRound} siteKey={siteKey} onToken={setBotToken} />
              ) : null}

              <div className="row auth-actions">
                <button
                  type="button"
                  className="ghost auth-actions__back"
                  onClick={() => { setStep("invite"); setGoogleData(null); setError(null); }}
                >
                  <ChevronLeft size={18} aria-hidden="true" /> Back
                </button>
                <button type="submit" disabled={loading || (needsBotCheck && !botToken)} className="auth-actions__go">
                  {loading ? "Creating your account…" : "Join HealAll"}
                </button>
              </div>
            </form>
          </>
        )}

        {error ? <p className="notice notice--error" role="alert">{error}</p> : null}

        <p className="auth-footer">
          Already a member? <Link href="/login">Sign in</Link>
        </p>
      </div>
    </main>
  );
}
