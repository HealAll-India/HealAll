"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ShieldCheck } from "lucide-react";

import { createPost, deletePost, submitPost } from "@/lib/api/posts";
import { ApiError } from "@/lib/api/client";
import { useSocieties } from "@/lib/hooks/use-societies";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { CreatePostPayload } from "@/lib/types/api";
import { SocietyField } from "@/components/posts/society-field";
import { WhoForSection } from "@/components/posts/who-for-section";
import { AuthRequired } from "@/components/ui/auth-required";
import { IndiaLocationPicker } from "@/components/ui/india-location-picker";
import { MapPicker } from "@/components/ui/map-picker";
import { CATEGORIES, URGENCIES, urgencyMeta } from "@/lib/ui/post-meta";

export default function NewPostPage() {
  const router = useRouter();
  const hydrated = useHydrated();
  const token = useAuthStore((state) => state.accessToken);
  const needsInvite = useAuthStore((state) => state.user?.needs_invite === true);

  const [loading, setLoading] = useState(false);
  const [submitNow, setSubmitNow] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [payload, setPayload] = useState<CreatePostPayload>({
    title: "",
    description: "",
    category: "emotional_support" as CreatePostPayload["category"],
    urgency: "normal",
    city: "",
    address: "",
    pincode: "",
    society: "",
    latitude: null,
    longitude: null,
    contact_prefs: { comments: true, dm_with_consent: true },
    on_behalf_of: null,
    on_behalf_consent: false
  });
  const { supported, societies } = useSocieties(token, payload.city.startsWith(",") ? "" : payload.city);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) {
      return;
    }

    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      const created = await createPost(token, payload);
      const lostSociety = Boolean(payload.society?.trim()) && !created.society;
      const lostWhoFor = Boolean(payload.on_behalf_of) && !created.for_someone_else;
      if (lostSociety || lostWhoFor) {
        // An API from before these fields drops them without saying so. Never send that version.
        await deletePost(token, created.id).catch(() => undefined);
        setError("HealAll is being updated, so your request wasn't sent. Please try again in a few minutes.");
        return;
      }
      if (submitNow) {
        await submitPost(token, created.id);
        setMessage(needsInvite ? "Sent. The HealAll team will check your request." : "Sent. Verified members will review your request.");
      } else {
        setMessage("Saved as a draft.");
      }
      router.push(`/posts/${created.id}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else if (err instanceof Error) {
        // Non-API failure (network/CORS/abort). Surface the real reason instead
        // of a generic "Failed to create post" so users can act on it.
        setError("We couldn't reach HealAll. Check your connection and try again.");
      } else {
        setError("We couldn't send your request. Try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  const urgency = urgencyMeta(payload.urgency);

  return (
    <main className="page compose-page">
      {!hydrated ? null : token ? (
        <>
          <Link href="/feed" className="pd-back-link">
            <ChevronLeft size={18} aria-hidden="true" /> Feed
          </Link>
          <header className="compose-head">
            <h1 className="compose-head__title">Ask for help</h1>
            <p className="compose-head__sub">
              Say what you need and by when. Members nearby will see it once {needsInvite ? "the HealAll team" : "the community"} approves it.
            </p>
            {needsInvite ? (
              <p className="compose-hint">
                Without an invite code you can have one request at a time. Have a code? <Link href="/profile#invite-code">Add it</Link>
              </p>
            ) : null}
          </header>

          <form className="compose-form" onSubmit={handleSubmit}>
            <section className="card stack" aria-labelledby="compose-what">
              <h2 id="compose-what" className="compose-section">What do you need?</h2>
              <label>
                Title
                <input
                  value={payload.title}
                  onChange={e => setPayload(p => ({ ...p, title: e.target.value }))}
                  placeholder="For example: B+ blood needed at AIIMS by 6 PM"
                  minLength={5}
                  maxLength={200}
                  enterKeyHint="next"
                  required
                />
              </label>
              <label>
                Details
                <textarea
                  value={payload.description}
                  onChange={e => setPayload(p => ({ ...p, description: e.target.value }))}
                  placeholder="Who it's for, what exactly is needed, and the deadline"
                  minLength={20}
                  rows={5}
                  required
                />
                <span className="compose-count" aria-live="polite">
                  {payload.description.trim().length < 20
                    ? `${20 - payload.description.trim().length} more characters needed`
                    : "Looks good"}
                </span>
              </label>
            </section>

            {supported ? (
              <WhoForSection
                value={payload.on_behalf_of ?? null}
                consent={payload.on_behalf_consent ?? false}
                onChange={(who) => setPayload(p => ({ ...p, on_behalf_of: who, on_behalf_consent: false }))}
                onConsent={(given) => setPayload(p => ({ ...p, on_behalf_consent: given }))}
              />
            ) : null}

            <section className="card stack" aria-labelledby="compose-kind">
              <h2 id="compose-kind" className="compose-section">What kind of help?</h2>
              <div className="compose-cats" role="radiogroup" aria-labelledby="compose-kind">
                {CATEGORIES.map(({ value, label, hint, Icon }) => (
                  <label key={value} className={`compose-cat cat-tone--${value}`}>
                    <input
                      type="radio"
                      name="category"
                      value={value}
                      checked={payload.category === value}
                      onChange={() => setPayload(p => ({ ...p, category: value }))}
                    />
                    <span className="compose-cat__body">
                      <Icon size={20} aria-hidden="true" />
                      <span className="compose-cat__label">{label}</span>
                      <span className="compose-cat__hint">{hint}</span>
                    </span>
                  </label>
                ))}
              </div>

              <fieldset className="compose-urgency">
                <legend className="compose-section">How soon?</legend>
                <div className="segmented">
                  {URGENCIES.map(({ value, label }) => (
                    <label key={value} className="segmented__option">
                      <input
                        type="radio"
                        name="urgency"
                        value={value}
                        checked={payload.urgency === value}
                        onChange={() => setPayload(p => ({ ...p, urgency: value }))}
                      />
                      <span className="segmented__label">{label}</span>
                    </label>
                  ))}
                </div>
                {urgency ? <p className="compose-hint">{urgency.hint}</p> : null}
              </fieldset>

              {(payload.category === "emotional_support" || payload.category === "urgent" || payload.urgency === "critical") && (
                <p className="crisis-note">
                  HealAll members are volunteers, not an emergency service. If you or someone near you is in
                  danger, call <a href="tel:112">112</a>. To talk to a trained counsellor any time, call
                  Tele-MANAS on <a href="tel:14416">14416</a>.
                </p>
              )}
            </section>

            <section className="card stack" aria-labelledby="compose-where">
              <h2 id="compose-where" className="compose-section">
                Where? <span className="required-mark" aria-hidden="true">*</span>
              </h2>
              <div className="stack location-stack">
                <IndiaLocationPicker
                  value={payload.city}
                  onChange={(combined) => setPayload(p => ({ ...p, city: combined }))}
                  required
                />
                <div className="row location-row">
                  <label className="location-address">
                    Nearest landmark
                    <input
                      value={payload.address}
                      onChange={e => setPayload(p => ({ ...p, address: e.target.value }))}
                      placeholder="For example: near AIIMS Gate 3"
                      minLength={3}
                      maxLength={300}
                      required
                    />
                  </label>
                  <label className="location-pincode">
                    Pincode
                    <input
                      value={payload.pincode}
                      onChange={e => setPayload(p => ({ ...p, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) }))}
                      placeholder="110029"
                      inputMode="numeric"
                      autoComplete="postal-code"
                      pattern="^[1-9][0-9]{5}$"
                      required
                    />
                  </label>
                </div>
                {supported ? (
                  <SocietyField
                    value={payload.society ?? ""}
                    onChange={(society) => setPayload(p => ({ ...p, society }))}
                    societies={societies}
                  />
                ) : null}
                <details className="location-safety">
                  <summary><ShieldCheck size={16} aria-hidden="true" /> Stay safe when you share a location</summary>
                  <ul>
                    <li>Drop the pin at a nearby landmark, like a hospital, metro station or crossing. Not your home, a child&apos;s school or your workplace.</li>
                    <li>
                      Other members see only the rough area. Helpers you accept, your case&apos;s coordinator, the verifiers who
                      checked your request and HealAll admins see the exact pin and landmark. Once shared, assume it can&apos;t
                      be taken back.
                    </li>
                    <li>Never add door numbers, gate codes or floor details to the landmark.</li>
                    <li>If you&apos;re unsure, leave the pin out. City and pincode are enough for most requests.</li>
                  </ul>
                  <p className="location-safety__note">Your live location is shown only to you and is never sent to our servers.</p>
                </details>
                <MapPicker
                  latitude={payload.latitude ?? null}
                  longitude={payload.longitude ?? null}
                  onChange={(lat, lng) => setPayload(p => ({ ...p, latitude: lat, longitude: lng }))}
                  enableLocate
                />
              </div>
            </section>

            {error ? <p className="notice notice--error" role="alert">{error}</p> : null}
            {message ? <p className="notice notice--success" role="status">{message}</p> : null}

            <div className="compose-submit">
              <label className="compose-submit__draft">
                <input type="checkbox" checked={!submitNow} onChange={e => setSubmitNow(!e.target.checked)} />
                Save as a draft instead
              </label>
              <button className="btn-lg compose-submit__btn" disabled={loading} type="submit">
                {loading ? "Sending…" : submitNow ? "Send for approval" : "Save draft"}
              </button>
            </div>
          </form>
        </>
      ) : (
        <AuthRequired />
      )}
    </main>
  );
}
