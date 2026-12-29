import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
const SITE = "http://localhost:3000";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
spawn("node", ["api.mjs"], { stdio: "ignore" }).unref();
let site, failed = 0;
async function deploy(v) {
  if (site) { process.kill(-site.pid); await wait(800); }
  site = spawn("npx", ["next", "start", "-p", "3000"], { cwd: `/tmp/${v}`, detached: true, stdio: "ignore" });
  for (let i = 0; i < 60; i += 1) { try { if ((await (await fetch(`${SITE}/version`)).text()) === v) return; } catch {} await wait(300); }
  throw new Error("no site");
}
const browser = await chromium.launch({ channel: "chrome" });
async function phone(path, serviceWorkers) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.loads = 0; page.on("request", (r) => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) page.loads += 1; });
  page.on("pageerror", (e) => check("page error " + e.message, true, false));
  await page.goto(SITE + path); await wait(1200);
  return page;
}
const comeBack = async (page, ms = 1800) => { await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await wait(ms); };
const isNew = async (page) => { await page.getByRole("article").first().waitFor(); await wait(500); return (await page.getByRole("button", { name: "Share it" }).count()) > 0; };
function check(what, got, want) { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) failed += 1; console.log(`RESULT ${ok ? "PASS" : "FAIL"} ${what}: ${JSON.stringify(got)}${ok ? "" : `, wanted ${JSON.stringify(want)}`}`); }
const news = (page) => page.getByRole("link", { name: /^Announcements/ }).first();

for (const workers of ["allow", "block"]) {
  console.log(`RESULT --- service worker ${workers}`);
  await deploy("old");
  const [a, b, c, d, e, f] = await Promise.all(["/announcements", "/community", "/announcements", "/announcements", "/login", "/announcements"].map((p) => phone(p, workers)));
  check("before the deploy it is the old version, loaded once", [await isNew(a), a.loads], [false, 1]);
  await comeBack(a); check("coming back with nothing new doesn't reload", a.loads, 1);
  await c.goto(`${SITE}/changelog`); await wait(1000);
  await d.getByRole("button", { name: "Share" }).first().click(); await d.getByRole("group", { name: "Share this announcement" }).waitFor();
  const box = e.locator("main input:visible").first(); await box.fill("someone@example.com");

  await deploy("new");
  await comeBack(a); check("1 page left open, came back: new", [await isNew(a), a.loads], [true, 2]);
  await comeBack(a); await comeBack(a); check("1b coming back again doesn't reload", a.loads, 2);
  await comeBack(b); await news(b).click(); await b.waitForURL("**/announcements"); check("2 another page open, came back, tapped Announcements: new", await isNew(b), true);
  await c.goBack(); await wait(1800); check("3 went back to a saved page: new", await isNew(c), true);
  await comeBack(d); check("4 share choices open: left alone", [await isNew(d), d.loads, await d.getByRole("group", { name: "Share this announcement" }).count()], [false, 1, 1]);
  await d.getByRole("button", { name: "Share" }).first().click(); await comeBack(d); check("4b choices closed, came back: new", [await isNew(d), d.loads], [true, 2]);
  await comeBack(e); check("5 words typed on the sign-in page: kept", [await box.inputValue(), e.loads], ["someone@example.com", 1]);
  await f.route("**/version", (r) => r.fulfill({ body: "never-matches" }));
  for (let i = 0; i < 6; i += 1) await comeBack(f, 900);
  check("6 a version that never matches: one reload, no loop", f.loads, 2);
  for (const p of [a, b, c, d, e, f]) await p.context().close();
}
console.log(`RESULT ${failed} failed`);
await browser.close(); process.kill(-site.pid); process.exit(failed ? 1 : 0);
