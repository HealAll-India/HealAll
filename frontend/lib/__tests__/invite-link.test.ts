import { describe, expect, it } from "vitest";

import { inviteFromSearch, inviteLink, signupPath } from "@/lib/invite-link";

describe("invite links", () => {
  it("read the code from ?invite= or ?code=", () => {
    expect(inviteFromSearch("?invite=HEAL-AB12CD")).toBe("HEAL-AB12CD");
    expect(inviteFromSearch("?code=%20HEAL-AB12CD%20")).toBe("HEAL-AB12CD");
    expect(inviteFromSearch("")).toBe("");
  });

  it("ignore anything that can't be a code", () => {
    for (const bad of ["?invite=abc", "?invite=%3Cscript%3E", "?invite=HEAL AB12CD", `?invite=${"A".repeat(21)}`]) {
      expect(inviteFromSearch(bad)).toBe("");
    }
  });

  it("build the link and keep the code between sign-up pages", () => {
    expect(inviteLink("HEAL-AB12CD")).toBe("https://healallindia.com/signup?invite=HEAL-AB12CD");
    expect(signupPath("/signup/otp", " HEAL-AB12CD ")).toBe("/signup/otp?invite=HEAL-AB12CD");
    expect(signupPath("/signup", "")).toBe("/signup");
  });
});
