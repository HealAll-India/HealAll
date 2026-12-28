/**
 * What the signed-in member may do on a case. Mirrors `case_service.py`,
 * which stays the real guard; this only decides which controls to show, so
 * nobody is offered a button the API will refuse.
 */
import type { CaseResponse, UserInfo } from "@/lib/types/api";

/** Same roles as `VERIFIER_ROLES` in the API. */
const STAFF_ROLES = ["case_verifier", "admin", "head_admin"];

/** "checker": checked the request once, but isn't staff any more. */
export type CasePart = "author" | "coordinator" | "helper" | "staff" | "checker";

export interface CaseAccess {
  part: CasePart;
  /** Ask to join as a helper. The author decides. */
  canOffer: boolean;
  /** Got a no: when they can ask to join again. */
  askAgainAt: string | null;
  /** Asked to join and still waiting, so they can take it back. */
  isWaiting: boolean;
  /** Stop helping. */
  canLeave: boolean;
  /** Close the case, or ask for it to be closed. */
  canClose: boolean;
  /** Closing takes effect at once instead of waiting for a verifier. */
  closesDirectly: boolean;
  /** Reopen a closed case, or turn down a request to close it. */
  canReopen: boolean;
}

export function caseAccess(item: CaseResponse, viewer: Pick<UserInfo, "id" | "roles">): CaseAccess {
  const isAuthor = item.post.author_id === viewer.id;
  const isCoordinator = item.owner?.id === viewer.id;
  const isStaff = viewer.roles.some((role) => STAFF_ROLES.includes(role));
  const isClosed = item.status === "closed";
  const isClosing = item.status === "closure_requested";
  const isWaiting = item.viewer_has_offered === true;
  // Undefined while the API is a version behind: joining there takes effect at once, without the author's yes.
  const mayJoin = item.viewer_has_offered === false && item.viewer_is_helper === false && !isAuthor && !isCoordinator && !isClosed && !isClosing;

  // An API that's a version behind doesn't say whether the viewer helps, and doesn't check which request
  // to close staff have seen. Until it does, they can't decide, not even on their own case: it might be
  // about one they haven't read.
  const decides = isStaff && item.viewer_is_helper !== undefined;

  // Whoever else can open the case is almost always a helper.
  const isHelper = item.viewer_is_helper ?? !isStaff;

  return {
    part: isAuthor ? "author" : isCoordinator ? "coordinator" : isHelper ? "helper" : isStaff ? "staff" : "checker",
    canOffer: mayJoin && !item.ask_again_at,
    askAgainAt: mayJoin && item.ask_again_at ? item.ask_again_at : null,
    isWaiting,
    canLeave: item.viewer_is_helper === true && !isClosed,
    canClose: !isClosed && (isStaff ? decides : (isAuthor || isCoordinator) && !isClosing),
    closesDirectly: isStaff,
    canReopen: decides && (isClosed || isClosing),
  };
}

/** The member's own part in a case, for lists. Those just looking in get none. */
export const PART_LABEL: Record<CasePart, string | null> = {
  author: "Your request",
  coordinator: "You're coordinating",
  helper: "You're helping",
  staff: null,
  checker: null,
};
