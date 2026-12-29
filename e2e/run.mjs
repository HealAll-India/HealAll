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
  const small = await page.$$eval(".topbar a, .topbar button, .members button.ghost, .members select", (els) => els.filter((e) => e.offsetParent && e.getBoundingClientRect().height < 36).map((e) => e.outerHTML.slice(0, 80)));
  if (small.length) problems.push(`${name} small targets: ${small}`);
  await page.screenshot({ path: `shots/${name}.png` });
  console.log("shot", name);
}

const cards = (p) => p.locator("li.member");
for (const [label, w, h, phone] of [["phone", 390, 844, true], ["small", 320, 640, true], ["desktop", 1366, 850, false]]) {
  const p = await as({ phone: "m2", small: "m3", desktop: "m4" }[label], w, h, phone);
  await p.goto(`${SITE}/members`);
  await cards(p).first().waitFor();
  assert.equal(await cards(p).count(), 24);
  await shot(p, `${label}-members`);
  await p.getByRole("button", { name: "Show more members" }).click();
  await p.waitForFunction(() => document.querySelectorAll("li.member").length === 48);
  await p.getByRole("button", { name: "Show more members" }).click();
  await p.waitForFunction(() => document.querySelectorAll("li.member").length === 62);
  assert.equal(await p.getByRole("button", { name: "Show more members" }).count(), 0);
  await p.getByLabel("City").selectOption("Pune, Maharashtra");
  await p.waitForFunction(() => { const c = [...document.querySelectorAll("li.member")]; return c.length && c.length < 24 && c.every((e) => e.textContent.includes("Pune")); });
  await p.locator(".members__filters select").nth(1).selectOption("Driving");
  await p.waitForFunction(() => { const c = [...document.querySelectorAll("li.member")]; return document.querySelector("ul.members__list")?.ariaBusy === "false" && c.every((e) => e.textContent.includes("Pune")) ; });
  await shot(p, `${label}-filtered`);
  const calls = []; p.on("request", (r) => { if (r.url().includes("/v1/members")) calls.push(r.url()); });
  await p.locator(".members__filters select").nth(1).selectOption("");
  await p.waitForTimeout(500);
  assert.deepEqual(calls, [], "a filter just used is kept in the browser");
}
// Asha picks a tag and hides; Ravi stops seeing her.
const asha = await as("asha", 390, 844, true);
await asha.goto(`${SITE}/members`); await asha.getByText("Asha Rao").waitFor();
await asha.getByRole("link", { name: "Hide me" }).click();
await asha.getByLabel("Your tag (optional)").selectOption({ label: "Student" });
await asha.getByRole("button", { name: "Save changes" }).click();
await asha.locator(".prof-head .member-tag", { hasText: "Student" }).waitFor();
await asha.waitForTimeout(6000); // the "Profile updated" message
await asha.locator("#edit-profile").getByLabel("Your tag (optional)").scrollIntoViewIfNeeded(); await shot(asha, "phone-tag");
await asha.getByLabel("Show me in the members list").uncheck();
await asha.getByRole("button", { name: "Save privacy settings" }).click();
await asha.waitForTimeout(6000);
await asha.getByLabel("Show me in the members list").scrollIntoViewIfNeeded(); await shot(asha, "phone-hide-switch");
await asha.goto(`${SITE}/members`); await asha.getByText("You're hidden from this list.").waitFor();
assert.equal(await asha.getByText("Asha Rao").count(), 0);
const ravi = await as("ravi", 1366, 850, false);
await ravi.goto(`${SITE}/members`); await cards(ravi).first().waitFor();
assert.equal(await ravi.getByText("Asha Rao").count(), 0);
await ravi.getByRole("button", { name: /account menu/i }).click();
await ravi.getByRole("menuitem", { name: "Members" }).waitFor();
const visitor = await as(null, 390, 844, true);
await visitor.goto(`${SITE}/members`); await visitor.getByText("Sign in to continue").waitFor();
assert.match(await visitor.locator('meta[name="robots"]').first().getAttribute("content"), /noindex/);
await visitor.goto(`${SITE}/signup/otp`); await visitor.getByText("You can hide yourself any time").scrollIntoViewIfNeeded(); await shot(visitor, "phone-signup-note");
await browser.close();
console.log("PROBLEMS", JSON.stringify(problems, null, 1));
process.exit(problems.length ? 1 : 0);
