import { describe, expect, it } from "vitest";

import type { CaseResponse } from "@/lib/types/api";
import { caseAccess } from "@/lib/ui/case-access";

function make(overrides: Partial<CaseResponse> = {}): CaseResponse {
  return {
    id: "k1",
    post: { id: "p1", title: "T", category: "urgent", urgency: "normal", city: "Pune", author_id: "author" },
    owner: { id: "coord", name: "Asha", verification_level: 1 },
    status: "active",
    helper_count: 1,
    viewer_is_helper: false,
    viewer_has_offered: false,
    closure_requested_by: null,
    closure_requested_at: null,
    closed_at: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

const member = (id: string, ...roles: string[]) => ({ id, roles: ["helper", ...roles] });

describe("caseAccess", () => {
  it.each(["active", "reopened"])("lets the author and the coordinator ask to close a case that is %s", (status) => {
    for (const id of ["author", "coord"]) {
      const access = caseAccess(make({ status }), member(id));
      expect(access).toMatchObject({ canClose: true, closesDirectly: false, canOffer: false, canReopen: false });
    }
  });

  it("gives helpers a way out, and no close or join buttons the API would refuse", () => {
    const access = caseAccess(make({ viewer_is_helper: true }), member("h"));
    expect(access).toMatchObject({ part: "helper", canLeave: true, canClose: false, canOffer: false, canReopen: false });
  });

  it("shows someone who asked to join as waiting, not as a helper", () => {
    const access = caseAccess(make({ viewer_has_offered: true }), member("s", "admin"));
    expect(access).toMatchObject({ part: "staff", isWaiting: true, canOffer: false, canLeave: false });
  });

  it("gives staff who got a no the date they can ask again, not a button", () => {
    const item = make({ ask_again_at: "2027-01-03T10:45:00Z" });
    expect(caseAccess(item, member("s", "admin"))).toMatchObject({ canOffer: false, askAgainAt: "2027-01-03T10:45:00Z" });
    expect(caseAccess({ ...item, status: "closed" }, member("s", "admin")).askAgainAt).toBeNull();
  });

  it("lets staff who aren't on the case ask to join it", () => {
    for (const role of ["case_verifier", "admin", "head_admin"]) {
      expect(caseAccess(make(), member("s", role))).toMatchObject({ part: "staff", canOffer: true, canClose: true, closesDirectly: true });
    }
  });

  it("doesn't treat moderators as staff here: the API doesn't", () => {
    expect(caseAccess(make(), member("m", "moderator"))).toMatchObject({ canClose: false, canReopen: false });
  });

  it("leaves a pending close to staff, who can confirm it or keep the case open", () => {
    const item = make({ status: "closure_requested" });
    expect(caseAccess(item, member("author"))).toMatchObject({ canClose: false, canReopen: false });
    expect(caseAccess(item, member("s", "admin"))).toMatchObject({ canClose: true, canReopen: true, canOffer: false });
  });

  it("allows only reopening, by staff, once closed", () => {
    const item = make({ status: "closed", viewer_is_helper: true });
    expect(caseAccess(item, member("h"))).toMatchObject({ canLeave: false, canClose: false, canReopen: false });
    expect(caseAccess(item, member("h", "case_verifier"))).toMatchObject({ canLeave: false, canClose: false, canReopen: true });
  });

  it("takes members for helpers, and staff for staff, while the API doesn't say", () => {
    expect(caseAccess(make({ viewer_is_helper: undefined }), member("h")).part).toBe("helper");
    expect(caseAccess(make({ viewer_is_helper: undefined }), member("s", "case_verifier")).part).toBe("staff");
  });

  it.each(["active", "closure_requested", "closed", "reopened"])("lets staff decide on a case that is %s only once the API checks what they saw", (status) => {
    const old = make({ status, viewer_is_helper: undefined });
    expect(caseAccess(old, member("s", "admin"))).toMatchObject({ canClose: false, canReopen: false });
    // Their own case included, where they close at once too.
    expect(caseAccess(old, member("author", "admin")).canClose).toBe(false);
    expect(caseAccess(old, member("coord", "case_verifier")).canClose).toBe(false);
    // Asking to close works as before.
    const open = status === "active" || status === "reopened";
    expect(caseAccess(old, member("author")).canClose).toBe(open);
  });

  it("doesn't take someone who once checked the request for staff", () => {
    expect(caseAccess(make(), member("v"))).toMatchObject({ part: "checker", canClose: false, canReopen: false });
  });

  it("offers neither joining nor leaving while the API doesn't say whether you help", () => {
    const access = caseAccess(make({ viewer_is_helper: undefined }), member("s", "admin"));
    expect(access).toMatchObject({ canOffer: false, canLeave: false });
  });
});
