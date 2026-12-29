import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
const SITE = "http://localhost:3000";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
spawn("node", ["api.mjs"], { stdio: "ignore" }).unref();
let site;
async function deploy(v) {
  if (site) { process.kill(-site.pid); await wait(800); }
  site = spawn("npx", ["next", "start", "-p", "3000"], { cwd: `/tmp/${v}/frontend`, detached: true, stdio: "ignore" });
  for (let i = 0; i < 60; i += 1) { try { if ((await fetch(SITE)).ok) return; } catch {} await wait(300); }
  throw new Error("no site");
}
const browser = await chromium.launch({ channel: "chrome" });
async function phone(serviceWorkers = "allow") {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.loads = 0; page.on("request", (r) => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) page.loads += 1; });
  return page;
}
const shares = async (page) => { await page.getByRole("article").first().waitFor(); await wait(700); return page.getByRole("button", { name: "Share" }).count(); };
const say = (what, n, page) => console.log(`RESULT ${what}: ${n ? "NEW version (Share shows)" : "OLD version (no Share)"}, page loads ${page.loads}`);
const news = (page) => page.getByRole("link", { name: /^Announcements/ }).first();

for (const workers of ["allow", "block"]) {
  console.log(`RESULT --- service worker ${workers}`);
  // 1. The page is left open while a new version goes live, then the phone comes back to it.
  await deploy("old");
  const a = await phone(workers);
  await a.goto(`${SITE}/announcements`); say("1 before the deploy", await shares(a), a); await wait(1500);
  const b = await phone(workers); await b.goto(`${SITE}/community`); await b.getByRole("contentinfo").waitFor(); await wait(1500);
  const c = await phone(workers); await c.goto(`${SITE}/announcements`); await shares(c); await c.goto(`${SITE}/changelog`); await wait(1500);
  await deploy("new");
  await a.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); });
  await wait(2500);
  say("1 same page, app brought back to the front", await shares(a), a);
  await a.getByRole("link", { name: "Changelog", exact: true }).click(); await a.waitForURL("**/changelog"); await wait(700);
  console.log(`RESULT 1b tapped Changelog: loads ${a.loads}, lists Share: ${await a.getByText("Share an announcement").count()}`);
  await news(a).click(); await a.waitForURL("**/announcements");
  say("1c then tapped Announcements", await shares(a), a);
  // 2. Another page was open; one tap goes to Announcements.
  await news(b).click(); await b.waitForURL("**/announcements");
  say("2 another page open, tapped Announcements", await shares(b), b);
  // 3. Back, and by the same rule a tab that Chrome brings back: may use the saved page without asking.
  await c.goBack(); say("3 went back to a saved page", await shares(c), c);
  await c.reload(); say("3b reloaded", await shares(c), c);
  for (const p of [a, b, c]) await p.context().close();
}
await browser.close(); process.kill(-site.pid); process.exit(0);
