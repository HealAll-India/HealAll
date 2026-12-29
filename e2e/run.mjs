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

for (const [label, w, h, phone] of [["phone", 390, 844, true], ["small", 320, 640, true], ["desktop", 1366, 900, false]]) {
  const p = await as("asha", w, h, phone);
  await p.goto(`${SITE}/admin/dashboard`);
  const card = p.locator("section", { has: p.getByRole("heading", { name: "Email about the members list" }) }).last();
  await card.getByText("70 members still to get it, 0 sent.").waitFor();
  await card.scrollIntoViewIfNeeded(); await shot(p, `${label}-card`);
  await card.getByRole("button", { name: "Read it and send" }).click();
  await card.getByText("Hi [first name],").waitFor();
  await card.getByText("The other 10 wait until tomorrow").waitFor();
  await p.evaluate(() => document.querySelector("#members-email-title").scrollIntoView()); await shot(p, `${label}-confirm`);
  await card.screenshot({ path: `shots/${label}-whole.png` });
  if (phone) { await card.getByRole("button", { name: "Don't send" }).click(); continue; }
  // Close the page halfway, then carry on from a new one.
  await card.getByRole("button", { name: "Send to 60 members" }).click();
  await p.waitForResponse((r) => r.url().includes("members-list-email") && r.request().method() === "POST");
  await p.close();
  const q = await as("asha", w, h, phone);
  await q.waitForTimeout(3000);
  await q.goto(`${SITE}/admin/dashboard`);
  await q.getByRole("button", { name: "Read it and send" }).click();
  await q.getByRole("button", { name: /^Send to \d+ members$/ }).click();
  await q.getByText("Today's 60 are used up.").waitFor();
  await q.getByText("10 members still to get it, 60 sent.").waitFor();
  await q.locator("#members-email-title").scrollIntoViewIfNeeded(); await shot(q, "desktop-after");
}
const ravi = await as("ravi", 1366, 850, false);
await ravi.goto(`${SITE}/admin/dashboard`); await ravi.waitForTimeout(2500);
assert.equal(await ravi.getByText("Email about the members list").count(), 0);
await browser.close();
console.log("PROBLEMS", JSON.stringify(problems, null, 1));
process.exit(problems.length ? 1 : 0);
