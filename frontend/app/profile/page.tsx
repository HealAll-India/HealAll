"use client";

import Image from "next/image";
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";

import { AgeConfirmCard } from "@/components/profile/age-confirm-card";
import { NotificationsCard } from "@/components/profile/notifications-card";
import { DeleteAccountCard } from "@/components/profile/delete-account-card";
import { AuthRequired } from "@/components/ui/auth-required";
import { IndiaLocationPicker } from "@/components/ui/india-location-picker";
import { ApiError } from "@/lib/api/client";
import { presignProfilePhoto, putToPresignedUrl } from "@/lib/api/uploads";
import { addSkill, getMyProfile, updateMyProfile, updatePrivacy } from "@/lib/api/users";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { MyUserProfile } from "@/lib/types/api";

function RolePill({ role }: { role: string }) {
  const labels: Record<string, string> = {
    help_seeker: "Help seeker",
    helper: "Helper",
    moderator: "Moderator",
    admin: "Admin",
    head_admin: "Head admin",
  };
  return (
    <span
      style={{
        background: "#f3f4f6",
        color: "#374151",
        fontSize: "11px",
        fontWeight: 600,
        padding: "2px 10px",
        borderRadius: "999px",
      }}
    >
      {labels[role] ?? role}
    </span>
  );
}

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
    <main className="page">
      {/* Profile hero */}
      {profile && (
        <>
          <section className="prof-hero" style={{ marginBottom: "22px" }}>
            <div className="prof-hero__cover" />
            {/* Avatar with click-to-upload */}
            <div className="prof-avatar-wrap">
              <span className="av av-xl prof-avatar prof-avatar--fallback">
                {profile.avatar_url ? (
                  <Image
                    src={profile.avatar_url}
                    alt={profile.name}
                    width={96}
                    height={96}
                    className="prof-avatar__img"
                    unoptimized
                  />
                ) : (
                  profile.name[0]?.toUpperCase()
                )}
              </span>
              <button
                type="button"
                className="prof-avatar__edit"
                onClick={() => avatarInputRef.current?.click()}
                disabled={busy}
                aria-label={uploadingAvatar ? "Uploading photo" : "Change profile photo"}
              >
                {uploadingAvatar ? "…" : "📷"}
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

            {/* Info */}
            <div className="prof-hero__about">
              <div className="prof-hero__name">
                {profile.name}
                {profile.verification_level >= 1 && (
                  <span className="vpill">✓ Verified · L{profile.verification_level}</span>
                )}
              </div>
              <div className="prof-hero__handle">
                📍 {profile.city}
                {profile.age_range ? ` · ${profile.age_range}` : ""}
              </div>
              {profile.bio && <p className="prof-hero__bio">{profile.bio}</p>}
              <div className="prof-hero__meta">
                {profile.email_verified && <span>✓ Email verified</span>}
                {profile.phone_verified && <span>✓ Phone verified</span>}
                {profile.roles.map((r) => <RolePill key={r} role={r} />)}
              </div>
            </div>

            {/* Actions */}
            <div className="prof-hero__actions">
              <button type="button" style={{ fontSize: "13px" }}>Edit profile</button>
            </div>
          </section>

          {/* Stats grid */}
          <div className="stats-grid" style={{ marginBottom: "24px" }}>
            <div className="stat">
              <div className="stat__label">Verification</div>
              <div className="stat__num">L{profile.verification_level}</div>
              <div className="stat__sub">{profile.verification_level === 0 ? "Not verified" : "Verified member"}</div>
            </div>
            <div className="stat">
              <div className="stat__label">Skills</div>
              <div className="stat__num">{profile.skills.length}</div>
              <div className="stat__sub">Ways to help</div>
            </div>
            <div className="stat">
              <div className="stat__label">Email</div>
              <div className="stat__num" style={{ fontSize: "16px", lineHeight: 1.6 }}>{profile.email_verified ? "✓" : "No"}</div>
              <div className="stat__sub">{profile.email_verified ? "Verified" : "Not verified"}</div>
            </div>
            <div className="stat">
              <div className="stat__label">Phone</div>
              <div className="stat__num" style={{ fontSize: "16px", lineHeight: 1.6 }}>{profile.phone_verified ? "✓" : "No"}</div>
              <div className="stat__sub">{profile.phone_verified ? "Verified" : "Not verified"}</div>
            </div>
          </div>
        </>
      )}

      {loading && !profile && (
        <section className="card"><p className="muted">Loading profile…</p></section>
      )}

      {profile && (
        <>
          {profile.age_range === "13-17" && <AgeConfirmCard onUpdated={setProfile} />}

          {/* Edit details */}
          <section className="card stack" style={{ marginBottom: "16px" }}>
            <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>Edit profile</h2>
            <form className="stack" onSubmit={saveProfile} style={{ gap: "12px" }}>
              <label>
                Name
                <input
                  value={profile.name}
                  onChange={(e) => setProfile((p) => p ? { ...p, name: e.target.value } : p)}
                  required
                />
              </label>
              <IndiaLocationPicker
                value={profile.city}
                onChange={(combined) => setProfile((p) => p ? { ...p, city: combined } : p)}
                required
              />
              <p className="muted profile-city-hint">
                Saved as &quot;City, State&quot; and visible to community members per your privacy settings.
              </p>
              <label>
                Bio
                <textarea
                  value={profile.bio ?? ""}
                  onChange={(e) => setProfile((p) => p ? { ...p, bio: e.target.value } : p)}
                  placeholder="Tell the community a bit about yourself…"
                  rows={3}
                  style={{ resize: "vertical" }}
                />
              </label>
              <button type="submit" disabled={busy} style={{ width: "fit-content" }}>
                {saving ? "Saving…" : "Save changes"}
              </button>
            </form>
          </section>

          {/* Skills */}
          <section className="card stack" style={{ marginBottom: "16px" }}>
            <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>Skills &amp; ways I can help</h2>
            {profile.skills.length === 0 ? (
              <p className="muted" style={{ fontSize: "13px", margin: 0 }}>
                No skills added yet. Skills help people find the right helper.
              </p>
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {profile.skills.map((skill) => (
                  <span key={skill} className="skill-chip">{skill}</span>
                ))}
              </div>
            )}
            <div className="row" style={{ gap: "8px", marginTop: "4px" }}>
              <input
                placeholder="e.g. Legal advice, Medical, Coding…"
                value={newSkill}
                onChange={(e) => setNewSkill(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void handleAddSkill(); } }}
                style={{ flex: 1 }}
              />
              <button
                onClick={handleAddSkill}
                type="button"
                className="ghost"
                disabled={busy || !newSkill.trim()}
              >
                Add
              </button>
            </div>
          </section>

          {/* Privacy */}
          <section className="card stack" style={{ marginBottom: "16px" }}>
            <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>Privacy</h2>
            <p className="muted" style={{ fontSize: "13px", margin: 0 }}>
              Control what other community members can see on your public profile.
            </p>

            <div className="stack" style={{ gap: "12px" }}>
              {(
                [
                  { key: "show_email",     label: "Show email address",    desc: "Others can see your email on your profile" },
                  { key: "show_phone",     label: "Show phone number",     desc: "Others can see your phone on your profile" },
                  { key: "show_full_city", label: "Show full city name",   desc: "Others see your full city; otherwise just the region" },
                ] as const
              ).map(({ key, label, desc }) => (
                <label
                  key={key}
                  style={{ display: "flex", alignItems: "flex-start", gap: "12px", cursor: "pointer" }}
                >
                  <input
                    type="checkbox"
                    checked={profile.privacy_settings[key]}
                    onChange={(e) =>
                      setProfile((p) =>
                        p ? { ...p, privacy_settings: { ...p.privacy_settings, [key]: e.target.checked } } : p
                      )
                    }
                    style={{ marginTop: "2px", flexShrink: 0 }}
                  />
                  <div>
                    <p style={{ margin: 0, fontSize: "13px", fontWeight: 600, color: "#374151" }}>{label}</p>
                    <p style={{ margin: 0, fontSize: "11px", color: "#9ca3af" }}>{desc}</p>
                  </div>
                </label>
              ))}
            </div>

            <button onClick={savePrivacy} type="button" className="ghost" disabled={busy} style={{ width: "fit-content" }}>
              {saving ? "Saving…" : "Save privacy settings"}
            </button>
          </section>

          <NotificationsCard />
          <DeleteAccountCard key={memberId} />
        </>
      )}

      {success && <p className="success">{success}</p>}
      {error && <p className="error">{error}</p>}
    </main>
  );
}
