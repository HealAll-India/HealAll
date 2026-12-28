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
  /** Join as a helper. */
  canOffer: boolean;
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

  // An API that's a version behind doesn't say. Whoever else can open the case is almost always a helper.
  const isHelper = item.viewer_is_helper ?? !isStaff;

  return {
    part: isAuthor ? "author" : isCoordinator ? "coordinator" : isHelper ? "helper" : isStaff ? "staff" : "checker",
    canOffer: item.viewer_is_helper === false && !isAuthor && !isCoordinator && !isClosed && !isClosing,
    canLeave: item.viewer_is_helper === true && !isClosed,
    canClose: !isClosed && (isStaff || ((isAuthor || isCoordinator) && !isClosing)),
    closesDirectly: isStaff,
    // An API that's a version behind can't tell which request to close is turned down.
    canReopen: isStaff && (isClosed || (isClosing && item.viewer_is_helper !== undefined)),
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
