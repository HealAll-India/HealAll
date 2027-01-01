"use client";

import { InviteCodeForm } from "@/components/profile/invite-code-form";

/** For members who joined without an invite code: what it's for, and a place to add one. */
export function AddInviteCard({ token, onAdded }: { token: string; onAdded: () => void }) {
  return (
    <section className="card stack prof-section" id="invite-code" aria-labelledby="prof-invite-title">
      <h2 id="prof-invite-title" className="prof-section__title">Add your invite code</h2>
      <p className="muted">
        Without a code you can look around, and ask for help with one request at a time. Add one to comment, chat and help
        others.
      </p>
      <InviteCodeForm token={token} onAdded={onAdded} />
    </section>
  );
}
