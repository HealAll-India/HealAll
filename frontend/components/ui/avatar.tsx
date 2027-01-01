"use client";

import Image from "next/image";
import { useState } from "react";

type AvatarSize = "sm" | "md" | "lg" | "xl";

const PX: Record<AvatarSize, number> = { sm: 30, md: 40, lg: 56, xl: 88 };
const TONES = 6;

/** Up to two initials from a display name: "Aisha Khan" → "AK". */
export function initialsOf(name: string): string {
  // Words that start with a letter only, so "Anupam (Admin)" gives "AA", not "A(".
  const parts = name
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}]+/u, ""))
    .filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? "" : "";
  return (first + last).toUpperCase();
}

/** Stable tone index for a name, so the same person always gets the same colour. */
export function toneOf(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return Math.abs(h) % TONES;
}

interface Props {
  name: string;
  src?: string | null;
  size?: AvatarSize;
  className?: string;
}

/**
 * Initials on a soft tint (dark text, ≥ 4.6 : 1) or the member's photo. Initials
 * too when the photo is gone: it is deleted as soon as the member changes it.
 * Decorative by default — the name is always rendered next to it.
 */
export function Avatar({ name, src, size = "md", className }: Props) {
  const [gone, setGone] = useState<string | null>(null);
  const classes = ["avatar", `avatar--${size}`, `avatar--tone-${toneOf(name)}`, className]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={classes} aria-hidden="true">
      {src && src !== gone ? (
        <Image src={src} alt="" width={PX[size]} height={PX[size]} className="avatar__img" unoptimized onError={() => setGone(src)} />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}
