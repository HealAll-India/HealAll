"use client";

import { FormEvent, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { signup } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { useAuthRedirect } from "@/lib/hooks/use-auth-redirect";
import { useProvenWhatsApp } from "@/lib/hooks/use-proven-whatsapp";
import { useEarlyInput } from "@/lib/hooks/use-early-input";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useInviteRequired } from "@/lib/hooks/use-invite-required";
import { inviteFromSearch, signupPath } from "@/lib/invite-link";
import { rememberCodeAddress } from "@/lib/code-address";
import { ageRanges } from "@/lib/constants";
import { inviteErrorText, PHONE_ERROR, PHONE_HINT, toIndianMobile } from "@/lib/phone";
import type { SignupRequest } from "@/lib/types/api";
import { IndiaLocationPicker } from "@/components/ui/india-location-picker";
import { BotCheck } from "@/components/auth/bot-check";
import { WhatsAppProvenNote } from "@/components/auth/whatsapp-proven-note";
import { MembersListNote } from "@/components/auth/members-list-note";
import { TermsConsent } from "@/components/auth/terms-consent";

export default function OtpSignupPage() {
  const router = useRouter();
  useAuthRedirect();
  const hydrated = useHydrated();
  const { required: inviteRequired, siteKey, recheck: recheckInvite } = useInviteRequired();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [formData, setFormData] = useState<SignupRequest>({
    name: "",
    phone: "",
    email: "",
    city: "",
    age_range: "25-34",
    invite_code: "",
    roles: ["help_seeker"],
  });
  const formRef = useEarlyInput<HTMLFormElement>((form) => {
    const early = new FormData(form);
    const text = (name: string) => String(early.get(name) ?? "");
    // The location picker looks after itself.
    setFormData(prev => ({
      ...prev,
      invite_code: text("invite_code"),
      name: text("name"),
      email: text("email"),
      phone: text("phone"),
      age_range: text("age_range") as SignupRequest["age_range"],
      roles: early.getAll("roles") as SignupRequest["roles"],
    }));
  });

  // Confirmed by WhatsApp a moment ago, so it isn't typed again. Sign-up takes Indian numbers.
  const provenPhone = toIndianMobile(useProvenWhatsApp() ?? "");
  const phone = provenPhone ?? formData.phone;

  // An invite link fills in the code. It stays editable, and nothing is sent until they press on.
  useEffect(() => {
    const fromLink = inviteFromSearch(window.location.search);
    if (fromLink) setFormData((prev) => (prev.invite_code ? prev : { ...prev, invite_code: fromLink }));
  }, []);

  // People with a code skip Cloudflare's bot check.
  const [botToken, setBotToken] = useState<string | null>(null);
  const [checkRound, setCheckRound] = useState(0);
  const needsBotCheck = siteKey !== null && !inviteRequired && !formData.invite_code?.trim();

  function setRole(role: "helper" | "help_seeker", checked: boolean) {
    const roleSet = new Set(formData.roles);
    if (checked) roleSet.add(role); else roleSet.delete(role);
    setFormData(prev => ({ ...prev, roles: Array.from(roleSet) as SignupRequest["roles"] }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (formData.roles.length === 0) { setError("Choose at least one role"); return; }
    const normalizedPhone = toIndianMobile(phone);
    if (!normalizedPhone) { setError(PHONE_ERROR); return; }
    setLoading(true);
    try {
      const response = await signup({
        ...formData,
        phone: normalizedPhone,
        invite_code: formData.invite_code?.trim() || undefined,
        bot_check_token: needsBotCheck ? botToken ?? undefined : undefined,
      });
      setMessage(response.message);
      rememberCodeAddress(formData.email);
      router.push("/verify-otp");
    } catch (err) {
      const text = err instanceof ApiError ? err.message : "Signup failed";
      setError(err instanceof ApiError ? inviteErrorText(text) : text);
      if (/invite/i.test(text)) recheckInvite();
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
        <h1 className="auth-title">Join HealAll</h1>
        <p className="auth-subtitle">Sign up with your email. We&apos;ll send you a one-time code.</p>
        <Link href={signupPath("/signup", formData.invite_code ?? "")} className="auth-switch">
          <ChevronLeft size={16} aria-hidden="true" /> Use Google instead, it&apos;s faster
        </Link>

        <WhatsAppProvenNote joining />

        <form ref={formRef} className="auth-form auth-form--roomy" onSubmit={handleSubmit}>
          <label>
            {inviteRequired ? "Invite code" : "Invite code (optional)"}
            <input
              name="invite_code"
              value={formData.invite_code}
              onChange={e => setFormData(prev => ({ ...prev, invite_code: e.target.value }))}
              placeholder="HEAL-XXXXXX"
              autoCapitalize="characters"
              autoComplete="off"
              required={inviteRequired}
            />
          </label>
          <label>
            Full name
            <input name="name" value={formData.name} onChange={e => setFormData(prev => ({ ...prev, name: e.target.value }))} placeholder="Your name" autoComplete="name" required />
          </label>
          <label>
            Email
            <input type="email" name="email" value={formData.email} onChange={e => setFormData(prev => ({ ...prev, email: e.target.value }))} placeholder="you@example.com" autoComplete="email" inputMode="email" required />
          </label>
          <label>
            Mobile number
            <input name="phone" value={phone} readOnly={provenPhone !== null} onChange={e => setFormData(prev => ({ ...prev, phone: e.target.value }))} placeholder="98765 43210" inputMode="tel" autoComplete="tel-national" required />
            <span className="auth-hint">{provenPhone ? "Confirmed by WhatsApp." : PHONE_HINT}</span>
          </label>
          <IndiaLocationPicker
            value={formData.city}
            onChange={(combined) => setFormData(prev => ({ ...prev, city: combined }))}
            required
          />
          <label>
            Age range
            <select name="age_range" value={formData.age_range} onChange={e => setFormData(prev => ({ ...prev, age_range: e.target.value as SignupRequest["age_range"] }))}>
              {ageRanges.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
            <span className="auth-hint">HealAll is for people 18 and over.</span>
          </label>
          <fieldset className="auth-roles">
            <legend>I want to</legend>
            <label className="auth-check">
              <input type="checkbox" name="roles" value="help_seeker" checked={formData.roles.includes("help_seeker")} onChange={e => setRole("help_seeker", e.target.checked)} />
              Ask the community for help
            </label>
            <label className="auth-check">
              <input type="checkbox" name="roles" value="helper" checked={formData.roles.includes("helper")} onChange={e => setRole("helper", e.target.checked)} />
              Offer help to others
            </label>
          </fieldset>
          <MembersListNote />
          <TermsConsent />

          {needsBotCheck && siteKey ? (
            <BotCheck key={checkRound} siteKey={siteKey} onToken={setBotToken} />
          ) : null}
          <button disabled={loading || !hydrated || (needsBotCheck && !botToken)} type="submit">
            {loading ? "Creating your account…" : "Create account"}
          </button>
        </form>
        {message ? <p className="notice notice--success" role="status">{message}</p> : null}
        {error ? <p className="notice notice--error" role="alert">{error}</p> : null}
        <p className="auth-footer">
          Already a member? <Link href="/login">Sign in</Link>
        </p>
      </div>
    </main>
  );
}
