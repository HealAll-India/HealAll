import { describe, expect, it } from "vitest";

import { announcementUrl, excerpt, whatsAppShareLink } from "@/lib/announcement-share";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

describe("excerpt", () => {
  it("keeps a short text whole, line breaks included", () => {
    expect(excerpt(" First.\n\n\n\nSecond. ", 100)).toBe("First.\n\nSecond.");
  });

  it("cuts a long one at a whole word", () => {
    expect(excerpt("We will never ask for money, on any app.", 29)).toBe("We will never ask for money…");
  });

  it("cuts text without spaces, and never through an emoji", () => {
    expect(excerpt("🙂".repeat(10), 4)).toBe(`${"🙂".repeat(4)}…`);
  });

  it("stops before the first link, so WhatsApp previews ours", () => {
    expect(excerpt("Read the terms at https://example.org/a. Thanks.", 100)).toBe("Read the terms at…");
    expect(excerpt("https://example.org", 100)).toBe("");
  });
});

describe("whatsAppShareLink", () => {
  const text = (body: string) =>
    new URL(whatsAppShareLink({ id: ID, title: "Hello & welcome", body })).searchParams.get("text");

  it("writes the title, a short text and the link, and nothing about who shares it", () => {
    expect(text("News, 100% free.")).toBe(`Hello & welcome\n\nNews, 100% free.\n\nhttps://healallindia.com/announcements/${ID}`);
  });

  it("has one link only, ours, however long the text is", () => {
    const message = text(`${"word ".repeat(400)} https://example.org`) ?? "";
    expect(message.match(/https?:\/\//g)).toHaveLength(1);
    expect(message.endsWith(announcementUrl(ID))).toBe(true);
    expect(message.length).toBeLessThan(400);
  });
});
