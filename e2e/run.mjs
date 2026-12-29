import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
const SITE = "http://localhost:3000";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
fs.mkdirSync("shots", { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const problems = [];
async function open(width, height, phone, sharing, admin = false) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, locale: "en-IN", timezoneId: "Asia/Kolkata", acceptDownloads: true });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE });
  // Stands in for the phone's share list, and like the real one insists on a tap.
  await context.addInitScript((on) => {
    if (!on) { delete Navigator.prototype.share; delete Navigator.prototype.canShare; return; }
    navigator.canShare = (d) => d.files?.every((f) => f.type === "image/png");
    navigator.share = async (d) => {
      if (!navigator.userActivation.isActive) throw new DOMException("no tap", "NotAllowedError");
      window.shared = { keys: Object.keys(d), name: d.files[0].name, type: d.files[0].type, size: d.files[0].size };
    };
  }, sharing);
  if (admin) await context.addInitScript(() => {
    localStorage.setItem("healall-auth", JSON.stringify({ state: { accessToken: "made-up", user: { id: "a", name: "Asha Rao", roles: ["head_admin"], verification_level: 0 } }, version: 0 }));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => problems.push(`${width}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/404|Failed to load|speed-insights/.test(m.text())) problems.push(`${width}: ${m.text().slice(0, 200)}`); });
  return page;
}
async function shot(page, name) {
  await page.waitForTimeout(500);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) problems.push(`${name} scrolls sideways by ${over}`);
  const out = await page.$$eval('.news-share, .news-share a, .news-share button, .news-share p', (els) => els.filter((e) => e.getBoundingClientRect().right > e.closest('.news-card').getBoundingClientRect().right - 8).map((e) => e.textContent.slice(0, 40)));
  if (out.length) problems.push(`${name} sticks out: ${out}`);
  await page.screenshot({ path: `shots/${name}.png` });
  console.log("shot", name);
}
const cards = (page) => page.getByRole("article");
const ready = (page) => page.waitForFunction(() => [...document.querySelectorAll(".news-share button")].every((b) => !b.disabled));

for (const [label, w, h, phone] of [["phone", 390, 844, true], ["small", 320, 640, true], ["computer", 1366, 850, false]]) {
  const page = await open(w, h, phone, phone);
  await page.goto(`${SITE}/announcements`);
  await cards(page).first().waitFor();
  await shot(page, `${label}-closed`);
  await cards(page).first().getByRole("button", { name: "Share" }).click();
  await ready(page);
  await cards(page).first().scrollIntoViewIfNeeded();
  await shot(page, `${label}-open`);
  assert.equal(await page.getByRole("button", { name: "Post to a story" }).count(), phone ? 1 : 0);
  if (phone) {
    await page.getByRole("button", { name: "Post to a story" }).click();
    await page.waitForFunction(() => window.shared);
    const shared = await page.evaluate(() => window.shared);
    console.log(label, "shared", shared);
    assert.deepEqual(shared.keys, ["files"]);
  }
  await page.getByRole("button", { name: "Copy link" }).click();
  await page.getByText("Link copied.").waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `https://healallindia.com/announcements/${id(1)}`);
}

// The story picture for every made-up announcement, as it is saved, from its own page.
const page = await open(1366, 850, false, false);
for (let n = 1; n <= 8; n += 1) {
  await page.goto(`${SITE}/announcements/${id(n)}`);
  const started = Date.now();
  await page.getByRole("button", { name: "Share" }).click();
  await ready(page);
  const took = Date.now() - started;
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save picture" }).click()]);
  assert.equal(download.suggestedFilename(), "healall-announcement.png");
  await download.saveAs(`shots/story-${n}.png`);
  console.log("story", n, `${took} ms`, fs.statSync(`shots/story-${n}.png`).size, "bytes");
}
// Signed in as an admin: Share sits with the admin's own buttons, and opens on a new post.
for (const [label, w, h, phone] of [["phone", 390, 844, true], ["computer", 1366, 850, false]]) {
  const a = await open(w, h, phone, phone, true);
  await a.goto(`${SITE}/announcements`);
  const first = cards(a).first();
  await first.waitFor();
  for (const name of ["Share", "Edit", "Unpin", "Delete"]) await first.getByRole("button", { name }).waitFor();
  await first.getByRole("button", { name: "Share" }).click(); await ready(a);
  await first.scrollIntoViewIfNeeded();
  await shot(a, `admin-${label}`);
  await first.getByRole("button", { name: "Share" }).click();
  await a.getByRole("button", { name: "New announcement" }).click();
  await a.getByRole("textbox", { name: "Title" }).fill(`Posted from a ${label} (sample)`);
  await a.getByRole("textbox", { name: "Message" }).fill("First line.\n\nSecond line, still made up.");
  await a.getByRole("button", { name: "Post announcement" }).click();
  const made = a.getByRole("article", { name: `Posted from a ${label} (sample)` });
  await made.getByRole("link", { name: "Send on WhatsApp" }).waitFor(); await ready(a);
  assert.equal(await a.getByRole("button", { name: "Share", expanded: true }).count(), 1);
  assert.ok(await made.getByRole("link", { name: "Send on WhatsApp" }).evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), "in view");
  await shot(a, `admin-${label}-posted`);
}
const p = await open(390, 844, true, true);
await p.goto(`${SITE}/announcements/${id(1)}`); await cards(p).first().waitFor(); await shot(p, "link-phone");
const gone = await p.goto(`${SITE}/announcements/${id(99)}`);
assert.equal(gone.status(), 404);
await p.getByText("isn't here any more").waitFor(); await shot(p, "gone-phone");
console.log(problems.length ? `PROBLEMS\n${problems.join("\n")}` : "no problems");
await browser.close();
process.exitCode = problems.length ? 1 : 0;
