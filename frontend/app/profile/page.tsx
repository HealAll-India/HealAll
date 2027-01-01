"use client";

import Link from "next/link";
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { Camera, Check, ChevronRight, Loader2, MapPin, Pencil, Plus } from "lucide-react";

import { AgeConfirmCard } from "@/components/profile/age-confirm-card";
import { NotificationsCard } from "@/components/profile/notifications-card";
import { BlockedMembersCard } from "@/components/profile/blocked-members-card";
import { AddInviteCard } from "@/components/profile/add-invite-card";
import { IdCheckCard } from "@/components/profile/id-check-card";
import { WhatsAppCard } from "@/components/profile/whatsapp-card";
import { DeleteAccountCard } from "@/components/profile/delete-account-card";
import { AuthRequired } from "@/components/ui/auth-required";
import { MemberTag } from "@/components/members/member-tag";
import { Avatar } from "@/components/ui/avatar";
import { Flash } from "@/components/ui/flash";
import { Skeleton } from "@/components/ui/skeleton";
import { VerifiedBadge } from "@/components/ui/verified-badge";
import { IndiaLocationPicker } from "@/components/ui/india-location-picker";
import { ApiError } from "@/lib/api/client";
import { presignProfilePhoto, putToPresignedUrl } from "@/lib/api/uploads";
import { addSkill, getMyProfile, updateMyProfile, updatePrivacy } from "@/lib/api/users";
import { ANNOUNCEMENTS_LIVE } from "@/lib/data/announcements";
import { COMMUNITY_IS_OPEN } from "@/lib/data/community";
import { MEMBERS_LIST_OPENS, MEMBERS_PAGE_OPEN, MEMBER_TAGS } from "@/lib/data/members";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { MyUserProfile } from "@/lib/types/api";

const ROLE_LABEL: Record<string, string> = {
  help_seeker: "Asks for help",
  helper: "Helper",
  case_verifier: "Case verifier",
  moderator: "Moderator",
  admin: "Admin",
  head_admin: "Head admin",
};

const PRIVACY_OPTIONS = [
  { key: "show_email", label: "Show my email address", desc: "Members can see your email on your profile." },
  { key: "show_phone", label: "Show my phone number", desc: "Members can see your phone number on your profile." },
  { key: "show_full_city", label: "Show my full city", desc: "Otherwise your profile and the members list leave your city out." },
  {
    key: "show_in_members",
    label: "Show me in the members list",
    desc:
      "Signed-in members see your name, photo, city, skills and tag there, never your phone, email or requests. " +
      (MEMBERS_PAGE_OPEN
        ? "Turn this off to hide yourself. It can take a few minutes."
        : `The list opens on ${MEMBERS_LIST_OPENS}. Turn this off now to stay out of it.`),
  },
] as const;

export default function ProfilePage() {
  const hydrated = useHydrated();
  const token = useAuthStore((s) => s.accessToken);
  const updateSession = useAuthStore((s) => s.updateSession);
  const sessionUser = useAuthStore((s) => s.user);

  const [profile, setProfile] = useState<MyUserProfile | null>(null);
  const [newSkill, setNewSkill] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  // Single busy flag so avatar upload and profile / privacy saves cannot run
  // concurrently. Otherwise a save that started before an upload could land
  // after it and PATCH the old avatar_url back.
  const busy = saving || uploadingAvatar;

  const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB
  const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];

  async function loadProfile(isCurrent: () => boolean = () => true) {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const loaded = await getMyProfile(token);
      if (isCurrent()) setProfile(loaded);
    } catch (err) {
      if (isCurrent()) setError(err instanceof ApiError ? err.message : "Failed to load profile");
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }

  // Load once per member, not per token: a renewal replaces the token every
  // 15 minutes and must not reload the form over unsaved edits. A load that
  // finishes after the member changed is dropped.
  const memberId = sessionUser?.id ?? null;
  useEffect(() => {
    if (!memberId) return;
    let current = true;
    void loadProfile(() => current);
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId]);

  async function saveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!token || !profile || busy) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await updateMyProfile(token, {
        name: profile.name,
        city: profile.city,
        bio: profile.bio ?? "",
        avatar_url: profile.avatar_url ?? "",
        // Only to an API that knows tags: it says so by sending one, or null.
        ...(profile.member_tag === undefined ? {} : { member_tag: profile.member_tag }),
      });
      setProfile(updated);
      if (sessionUser) {
        updateSession({ ...sessionUser, name: updated.name, city: updated.city, avatar_url: updated.avatar_url });
      }
      setSuccess("Profile updated.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update profile");
    } finally {
      setSaving(false);
    }
  }

  async function savePrivacy() {
    if (!token || !profile || busy) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const privacy = await updatePrivacy(token, profile.privacy_settings);
      setProfile((prev) => (prev ? { ...prev, privacy_settings: privacy } : prev));
      setSuccess("Privacy settings saved.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update privacy");
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset the input so picking the same file twice still fires onChange.
    e.target.value = "";
    if (!file || !token || !profile || busy) return;
    setError(null);
    setSuccess(null);

    if (!AVATAR_TYPES.includes(file.type)) {
      setError("Profile photo must be a JPG, PNG, or WebP image.");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError("Profile photo must be 5 MB or smaller.");
      return;
    }

    setUploadingAvatar(true);
    try {
      const presigned = await presignProfilePhoto(token, {
        file_name: file.name,
        content_type: file.type,
        size_bytes: file.size,
      });
      await putToPresignedUrl(presigned.upload_url, file);
      const publicUrl = presigned.public_url;
      if (!publicUrl) {
        throw new Error("Storage did not return a public URL for the photo.");
      }
      const updated = await updateMyProfile(token, {
        // Only the avatar. Sending the rest would silently commit any
        // unsaved edits to name/city/bio that the user hasn't clicked
        // "Save changes" on yet.
        avatar_url: publicUrl,
      });
      setProfile(updated);
      if (sessionUser) {
        updateSession({ ...sessionUser, name: updated.name, city: updated.city, avatar_url: updated.avatar_url });
      }
      setSuccess("Profile photo updated.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Failed to upload photo");
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleAddSkill() {
    if (!token || !newSkill.trim() || busy) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await addSkill(token, newSkill.trim());
      setNewSkill("");
      await loadProfile();
      setSuccess("Skill added.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add skill");
    } finally {
      setSaving(false);
    }
  }

  if (!hydrated) return null;
  if (!token) return <AuthRequired />;

  return (
    <main className="page prof-page">
      {loading && !profile ? (
        <section className="card prof-loading" aria-busy="true">
          <Skeleton className="skeleton--avatar" />
          <Skeleton className="skeleton--title" width="50%" />
          <Skeleton width="35%" />
        </section>
      ) : null}

      <Flash success={success} error={error} />

      {profile ? (
        <>
          <section className="card prof-head" aria-label="Your profile">
            <div className="prof-avatar-wrap">
              <Avatar name={profile.name} src={profile.avatar_url} size="xl" />
              <button
                type="button"
                className="prof-avatar__edit"
                onClick={() => avatarInputRef.current?.click()}
                disabled={busy}
                aria-label={uploadingAvatar ? "Uploading photo" : "Change profile photo"}
              >
                {uploadingAvatar ? <Loader2 size={16} className="spin" aria-hidden="true" /> : <Camera size={16} aria-hidden="true" />}
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAvatarChange}
                className="prof-avatar__input"
                disabled={busy}
                hidden
              />
            </div>
            <h1 className="prof-head__name">{profile.name}</h1>
            <VerifiedBadge level={profile.verification_level} />
            <MemberTag tag={profile.member_tag} />
            <p className="prof-head__meta">
              <MapPin size={15} aria-hidden="true" /> {profile.city}
            </p>
            {profile.bio ? <p className="prof-head__bio">{profile.bio}</p> : null}

            <dl className="prof-stats">
              <div>
                <dt>Trust level</dt>
                <dd>{profile.verification_level === 0 ? "New" : `L${profile.verification_level}`}</dd>
              </div>
              <div>
                <dt>Skills</dt>
                <dd>{profile.skills.length}</dd>
              </div>
              <div>
                <dt>Contact</dt>
                <dd className="prof-stats__checks">
                  <span data-ok={profile.email_verified}>{profile.email_verified ? <Check size={14} aria-hidden="true" /> : null}Email</span>
                  <span data-ok={profile.phone_verified}>{profile.phone_verified ? <Check size={14} aria-hidden="true" /> : null}Phone</span>
                </dd>
              </div>
            </dl>

            <ul className="prof-roles" aria-label="Your roles">
              {profile.roles.map((r) => <li key={r}>{ROLE_LABEL[r] ?? r.replace(/_/g, " ")}</li>)}
            </ul>

            <a href="#edit-profile" className="btn-secondary btn-block prof-head__edit">
              <Pencil size={16} aria-hidden="true" /> Edit profile
            </a>
          </section>

          {profile.needs_invite ? (
            <AddInviteCard token={token} onAdded={() => setProfile((p) => p ? { ...p, needs_invite: false } : p)} />
          ) : null}

          <IdCheckCard token={token} />

          {profile.age_range === "13-17" && <AgeConfirmCard onUpdated={setProfile} />}

          <section className="card stack prof-section" id="edit-profile" aria-labelledby="prof-edit-title">
            <h2 id="prof-edit-title" className="prof-section__title">Edit profile</h2>
            <form className="stack prof-form" onSubmit={saveProfile}>
              <label>
                Name
                <input
                  value={profile.name}
                  onChange={(e) => setProfile((p) => p ? { ...p, name: e.target.value } : p)}
                  autoComplete="name"
                  required
                />
              </label>
              <IndiaLocationPicker
                value={profile.city}
                onChange={(combined) => setProfile((p) => p ? { ...p, city: combined } : p)}
                required
              />
              <p className="muted profile-city-hint">
                Saved as &quot;City, State&quot;. Members see it as your privacy settings allow.
              </p>
              <label>
                Bio
                <textarea
                  value={profile.bio ?? ""}
                  onChange={(e) => setProfile((p) => p ? { ...p, bio: e.target.value } : p)}
                  placeholder="A line about you and how you like to help"
                  rows={3}
                />
              </label>
              {profile.member_tag === undefined ? null : (
                <label>
                  Your tag (optional)
                  <select
                    value={profile.member_tag ?? ""}
                    onChange={(e) => setProfile((p) => p ? { ...p, member_tag: e.target.value || null } : p)}
                  >
                    <option value="">No tag</option>
                    {Object.entries(MEMBER_TAGS).map(([key, label]) => (
                      <option key={key} value={key}>{label}</option>
                    ))}
                  </select>
                  <span className="muted profile-city-hint">
                    Shown next to your name in the members list, as your own words. HealAll doesn&apos;t check it.
                  </span>
                </label>
              )}
              <button type="submit" disabled={busy} className="prof-fit">
                {saving ? "Saving…" : "Save changes"}
              </button>
            </form>
          </section>

          <section className="card stack prof-section" aria-labelledby="prof-skills-title">
            <h2 id="prof-skills-title" className="prof-section__title">Skills and ways I can help</h2>
            {profile.skills.length === 0 ? (
              <p className="prof-hint">No skills yet. Skills help people find the right helper.</p>
            ) : (
              <ul className="prof-skills">
                {profile.skills.map((skill) => (
                  <li key={skill} className="skill-chip">{skill}</li>
                ))}
              </ul>
            )}
            <div className="row prof-skill-add">
              <label htmlFor="prof-new-skill" className="sr-only">Add a skill</label>
              <input
                id="prof-new-skill"
                placeholder="For example: legal advice, coding, Hindi"
                value={newSkill}
                onChange={(e) => setNewSkill(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void handleAddSkill(); } }}
                enterKeyHint="done"
              />
              <button onClick={handleAddSkill} type="button" className="ghost" disabled={busy || !newSkill.trim()}>
                <Plus size={16} aria-hidden="true" /> Add
              </button>
            </div>
          </section>

          <section className="card stack prof-section" id="privacy" aria-labelledby="prof-privacy-title">
            <h2 id="prof-privacy-title" className="prof-section__title">Privacy</h2>
            <p className="prof-hint">Choose what other members can see on your profile.</p>
            <div className="stack prof-privacy">
              {/* An API without the member list yet doesn't send that setting. */}
              {PRIVACY_OPTIONS.filter(({ key }) => profile.privacy_settings[key] !== undefined).map(({ key, label, desc }) => (
                <label key={key} className="prof-toggle">
                  <input
                    type="checkbox"
                    checked={profile.privacy_settings[key] ?? false}
                    onChange={(e) =>
                      setProfile((p) =>
                        p ? { ...p, privacy_settings: { ...p.privacy_settings, [key]: e.target.checked } } : p
                      )
                    }
                  />
                  <span>
                    <span className="prof-toggle__label">{label}</span>
                    <span className="prof-toggle__desc">{desc}</span>
                  </span>
                </label>
              ))}
            </div>
            <button onClick={savePrivacy} type="button" className="ghost prof-fit" disabled={busy}>
              {saving ? "Saving…" : "Save privacy settings"}
            </button>
          </section>

          <WhatsAppCard
            token={token}
            roles={profile.roles}
            linked={profile.whatsapp_linked ?? false}
            phone={profile.whatsapp_phone ?? null}
            onUnlinked={() => setProfile((p) => p ? { ...p, whatsapp_linked: false, whatsapp_phone: null } : p)}
          />

          <NotificationsCard />

          <BlockedMembersCard token={token} />

          <nav className="card prof-links" aria-label="About HealAll">
            {ANNOUNCEMENTS_LIVE ? (
              <Link href="/announcements">Announcements<ChevronRight size={18} aria-hidden="true" /></Link>
            ) : null}
            {COMMUNITY_IS_OPEN ? (
              <Link href="/community">Community on WhatsApp<ChevronRight size={18} aria-hidden="true" /></Link>
            ) : null}
            {MEMBERS_PAGE_OPEN && !profile.needs_invite ? (
              <Link href="/members">Members<ChevronRight size={18} aria-hidden="true" /></Link>
            ) : null}
            <Link href="/changelog">What&apos;s new<ChevronRight size={18} aria-hidden="true" /></Link>
            <Link href="/#community-guidelines">Community guidelines<ChevronRight size={18} aria-hidden="true" /></Link>
            <Link href="/privacy-policy">Privacy policy<ChevronRight size={18} aria-hidden="true" /></Link>
            <Link href="/terms">Terms<ChevronRight size={18} aria-hidden="true" /></Link>
            <Link href="/child-safety">Child safety<ChevronRight size={18} aria-hidden="true" /></Link>
            <a href="mailto:hello@healallindia.com">Contact us<ChevronRight size={18} aria-hidden="true" /></a>
          </nav>

          <DeleteAccountCard key={memberId} />
        </>
      ) : null}
    </main>
  );
}
