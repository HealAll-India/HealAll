import { describe, expect, it } from "vitest";

import { inviteErrorText, toIndianMobile } from "../phone";

describe("toIndianMobile", () => {
  it.each([
    ["9876543210", "+919876543210"],
    ["98765 43210", "+919876543210"],
    ["09876543210", "+919876543210"],
    ["098765-43210", "+919876543210"],
    ["919876543210", "+919876543210"],
    ["91 98765 43210", "+919876543210"],
    ["+919876543210", "+919876543210"],
    ["+91 98765 43210", "+919876543210"],
    ["+91-98765-43210", "+919876543210"],
    ["0091 98765 43210", "+919876543210"],
    ["(0) 98765 43210", "+919876543210"],
    [" 9198765432 ", "+919198765432"],
  ])("reads %s", (input, expected) => {
    expect(toIndianMobile(input)).toBe(expected);
  });

  it.each(["", "98765", "987654321", "98765432101", "+449876543210", "+91987654321", "phone"])(
    "refuses %s",
    (input) => {
      expect(toIndianMobile(input)).toBeNull();
    },
  );
});

describe("inviteErrorText", () => {
  it("adds a next step to invite errors", () => {
    expect(inviteErrorText("Invite code has been fully used")).toBe(
      "Invite code has been fully used. Check the code, or ask the HealAll team for a new one at hello@healallindia.com.",
    );
  });

  it("leaves other errors alone", () => {
    expect(inviteErrorText("Email already registered")).toBe("Email already registered");
  });
});
