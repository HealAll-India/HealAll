import type { OnBehalfOf } from "@/lib/types/api";

export interface OnBehalfMeta {
  value: OnBehalfOf;
  label: string;
  /** What the asker confirms before sending. */
  consent: string;
}

const ADULT_CONSENT = "They know I'm asking for them and they're OK with it, or they're too unwell to be asked right now.";

/** Wire values are `OnBehalfOf` in `app/models/post.py`. */
export const ON_BEHALF_OF: readonly OnBehalfMeta[] = [
  { value: "family", label: "A parent or relative", consent: ADULT_CONSENT },
  { value: "friend", label: "A friend or neighbour", consent: ADULT_CONSENT },
  { value: "child", label: "A child in my care", consent: "I'm this child's parent or guardian, and I'll be there for any help." },
  { value: "other", label: "Someone else", consent: ADULT_CONSENT },
];

export function onBehalfLabel(value: string): string {
  return ON_BEHALF_OF.find((o) => o.value === value)?.label ?? "Someone else";
}
