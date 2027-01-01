"use client";

import { InviteCodeForm } from "@/components/profile/invite-code-form";

/** For members who joined without an invite code: what it's for, and a place to add one. */
export function AddInviteCard({ token, onAdded }: { token: string; onAdded: () => void }) {
  return (
    <section className="card stack prof-section" aria-labelledby="prof-invite-title">
      <h2 id="prof-invite-title" className="prof-section__title">Want to help in person?</h2>
      <p className="muted">
        Add an invite code and you can ask to join people&apos;s cases. Everything else on HealAll works without one.
      </p>
      <InviteCodeForm token={token} onAdded={onAdded} />
    </section>
  );
}
