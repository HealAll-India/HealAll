/** The words of the notice that invites members to verify their ID. */

/** A closed notice stays away for this long on that device. */
export const ID_NOTICE_REST_DAYS = 14;

export interface IdNoticeWords {
  small: string;
  title: string;
  action: string;
}

export const ID_NOTICE: Record<"invite" | "retry", IdNoticeWords> = {
  invite: {
    small: "Asking for help never needs an ID",
    title: "Verify your ID to help in person",
    action: "Verify",
  },
  retry: {
    small: "Needed only to help in person",
    title: "Your ID wasn't accepted. Try again",
    action: "See why",
  },
};
