import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
const people = JSON.parse(fs.readFileSync("/tmp/people.json"));
const SITE = "http://localhost:3000";
fs.mkdirSync("shots", { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const problems = [];
async function as(who, width, height, phone) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, locale: "en-IN", timezoneId: "Asia/Kolkata" });
  if (who) await context.addInitScript((p) => { if (!localStorage.getItem("healall-auth")) localStorage.setItem("healall-auth", JSON.stringify({ state: { accessToken: p.token, user: p.user }, version: 0 })); }, people[who]);
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => problems.push(`${who} ${width}: ${e.message}`));
  return page;
}
async function shot(page, name) {
  await page.waitForTimeout(700);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) problems.push(`${name} scrolls sideways by ${over}`);
  const small = await page.$$eval(".topbar a, .topbar button, .news-page button", (els) => els.filter((e) => e.offsetParent && e.getBoundingClientRect().height < 36).map((e) => e.outerHTML.slice(0, 80)));
  if (small.length) problems.push(`${name} small targets: ${small}`);
  await page.screenshot({ path: `shots/${name}.png` });
  console.log("shot", name);
}
const news = (page) => page.getByRole("link", { name: /^Announcements/ }).first();
const small = await as("member", 320, 640, true);
await small.goto(`${SITE}/feed`); await news(small).waitFor(); await shot(small, "small-feed");
const m = await as("member", 390, 844, true);
await m.goto(`${SITE}/feed`);
await m.getByRole("link", { name: /^Announcements, \d+ new/ }).waitFor();
console.log("badge:", await news(m).getAttribute("aria-label"));
await shot(m, "phone-feed");
await news(m).click();
await m.getByRole("heading", { name: "Announcements", exact: true }).waitFor();
await m.getByText("The case page has a new look").waitFor();
await shot(m, "phone-page");
await m.getByRole("link", { name: "Announcements", exact: true }).first().waitFor(); // badge cleared
assert.equal(await m.getByRole("article").count(), 20);
await m.getByRole("button", { name: "Show older" }).click();
await m.waitForFunction(() => document.querySelectorAll("article").length === 23);
assert.equal(await m.getByRole("button", { name: /Edit|Delete|New announcement/ }).count(), 0);
await m.reload(); await m.getByRole("article").first().waitFor();
assert.equal(await m.getByText("New", { exact: true }).count(), 0, "nothing is new the second time");
const s2 = await as("member", 320, 640, true);
await s2.goto(`${SITE}/announcements`); await s2.getByRole("article").first().waitFor(); await shot(s2, "small-page");

for (const [label, w, h, phone] of [["phone", 390, 844, true], ["desktop", 1366, 850, false]]) {
  const a = await as("admin", w, h, phone);
  await a.goto(`${SITE}/announcements`);
  await a.getByRole("article").first().waitFor();
  await shot(a, `${label}-admin`);
  await a.getByRole("button", { name: "New announcement" }).click();
  await a.getByLabel("Title").fill(`Posted from ${label} (sample)`);
  await a.getByLabel("Message").fill("First line.\n\nSecond line, still made up.");
  await shot(a, `${label}-form`);
  await a.getByRole("button", { name: "Post announcement" }).click();
  const card = a.getByRole("article", { name: `Posted from ${label} (sample)` });
  await card.waitFor(); await shot(a, `${label}-posted`);
  await card.getByRole("button", { name: "Edit" }).click();
  await a.getByLabel("Title").fill(`Edited on ${label} (sample)`);
  await a.getByRole("button", { name: "Save changes" }).click();
  const edited = a.getByRole("article", { name: `Edited on ${label} (sample)` });
  await edited.getByText("Edited", { exact: false }).first().waitFor();
  await edited.getByRole("button", { name: "Pin" }).click();
  await edited.getByText("Pinned").waitFor();
  assert.match(await a.getByRole("article").first().innerText(), new RegExp(`Edited on ${label}`));
  await edited.getByRole("button", { name: "Delete" }).click();
  await shot(a, `${label}-delete`);
  await edited.getByRole("button", { name: "Yes, delete" }).click();
  await edited.waitFor({ state: "detached" });
}
const d = await as("member", 1366, 850, false);
await d.goto(`${SITE}/announcements`); await d.getByRole("article").first().waitFor(); await shot(d, "desktop-page");
const me = await as("member", 390, 844, true);
await me.goto(`${SITE}/profile`); await me.getByRole("navigation", { name: "About HealAll" }).getByRole("link", { name: "Announcements" }).waitFor();
for (const w of [390, 375, 360, 320]) {
  const v = await as(null, w, 760, true);
  await v.goto(`${SITE}/login`);
  await v.getByRole("link", { name: "Announcements", exact: true }).waitFor();
  await v.getByRole("link", { name: "Join", exact: true }).first().waitFor();
  const right = await v.$eval(".topbar__actions", (e) => e.lastElementChild.getBoundingClientRect().right);
  if (right > w) problems.push(`top bar runs ${right - w}px past the edge at ${w}`);
  await shot(v, `visitor-login-${w}`);
}
const v = await as(null, 390, 844, true);
await v.goto(`${SITE}/login`);
await news(v).click();
await v.getByText("The case page has a new look").waitFor();
assert.equal(await v.getByText("New", { exact: true }).count(), 0);
assert.equal(await v.getByRole("button", { name: /Edit|Delete|New announcement/ }).count(), 0);
await shot(v, "visitor-page");
const vd = await as(null, 1366, 850, false);
await vd.goto(`${SITE}/login`); await news(vd).waitFor(); await shot(vd, "visitor-desktop-login");
await browser.close();
console.log("PROBLEMS", JSON.stringify(problems, null, 1));
process.exit(problems.length ? 1 : 0);
