import { MEMBERS_LIST_OPENS, MEMBERS_PAGE_OPEN } from "@/lib/data/members";

/** Tells people who join about the member list, and that they can stay out of it. */
export function MembersListNote() {
  return (
    <p className="auth-hint">
      {MEMBERS_PAGE_OPEN
        ? "Signed-in members can see your name, photo, city and skills in the members list."
        : `From ${MEMBERS_LIST_OPENS}, signed-in members can see your name, photo, city and skills in a members list.`}{" "}
      You can hide yourself any time on your profile, under Privacy.
    </p>
  );
}
