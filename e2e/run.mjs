// Real Chrome through chromedriver's own HTTP protocol: no packages.
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";

mkdirSync("shots", { recursive: true });
const WEB = "http://localhost:3000";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sql = (q) => execFileSync("psql", ["-h", "localhost", "-U", "healall", "-d", "healall", "-Atc", q]).toString().trim();
const row = () => sql("select visitors||','||new_visitors from daily_visitors where day=(now() at time zone 'Asia/Kolkata')::date");
const calls = () => Number(execFileSync("sh", ["-c", "grep -c 'POST /v1/public/visits' /tmp/api.log || true"]).toString());
const preflights = () => Number(execFileSync("sh", ["-c", "grep -c 'OPTIONS /v1/public/visits' /tmp/api.log || true"]).toString());
const driver = spawn(process.env.CHROMEWEBDRIVER ? `${process.env.CHROMEWEBDRIVER}/chromedriver` : "chromedriver", ["--port=9515"], { stdio: "ignore" });
await sleep(1500);
async function wd(method, path, body) {
  const r = await fetch(`http://localhost:9515${path}`, { method, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (j.value?.error) throw new Error(`${path}: ${j.value.message}`);
  return j.value;
}
async function open(width, height, { person = true } = {}) {
  const args = ["--headless=new", "--no-sandbox", `--window-size=${Math.max(width, 500)},${height}`];
  if (person) args.push("--disable-blink-features=AutomationControlled");
  const o = { args };
  if (width < 500) o.mobileEmulation = { deviceMetrics: { width, height, pixelRatio: 2, touch: true } };
  const s = await wd("POST", "/session", { capabilities: { alwaysMatch: { browserName: "chrome", "goog:chromeOptions": o } } });
  const p = `/session/${s.sessionId}`;
  return {
    go: (u) => wd("POST", `${p}/url`, { url: u.startsWith("http") ? u : WEB + u }),
    js: (script) => wd("POST", `${p}/execute/sync`, { script, args: [] }),
    key: (k) => wd("POST", `${p}/actions`, { actions: [{ type: "key", id: "k", actions: [{ type: "keyDown", value: k }, { type: "keyUp", value: k }] }] }),
    wheel: (dy) => wd("POST", `${p}/actions`, { actions: [{ type: "wheel", id: "w", actions: [{ type: "scroll", x: 100, y: 300, deltaX: 0, deltaY: dy, duration: 50 }] }] }),
    tap: () => wd("POST", `${p}/actions`, { actions: [{ type: "pointer", id: "f", parameters: { pointerType: "touch" }, actions: [{ type: "pointerMove", duration: 0, x: 5, y: 400 }, { type: "pointerDown", button: 0 }, { type: "pointerUp", button: 0 }] }] }),
    shot: async (name) => writeFileSync(`shots/${name}.png`, Buffer.from(await wd("GET", `${p}/screenshot`), "base64")),
    quit: () => wd("DELETE", p),
  };
}
const ok = (m) => console.log("PASS", m);
const line = "return document.querySelector('.visitor-totals')?.innerText ?? null";
try {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(WEB)).ok) break; } catch {} await sleep(500); }

  const b = await open(1366, 900);
  await b.go("/"); await sleep(1500);
  assert.equal(row(), ""); ok("loading the page counts nobody");
  await b.js("window.scrollTo(0, 500); document.body.click()"); await sleep(500);
  assert.equal(row(), ""); ok("a script's scroll and click count nobody");
  assert.equal(await b.js(line), null); ok("no line on the home page while numbers are small");
  await b.wheel(300); await sleep(1500);
  assert.equal(row(), "1,1"); ok("scrolling counts a new visitor once");
  await b.key("a"); await b.go("/privacy-policy"); await b.key("a"); await sleep(1000);
  assert.equal(row(), "1,1"); ok("more use and another page don't count again");
  assert.match(await b.js("return localStorage.getItem('healall-visit')"), /^\d{4}-\d\d-\d\d$/); ok("the browser stores only a date");
  assert.equal(await b.js("return document.cookie"), ""); ok("no cookie");
  await b.js("const h=[...document.querySelectorAll('h2')].find(e=>e.textContent.startsWith('9.'));h.scrollIntoView();window.scrollBy(0,-80)"); await sleep(400);
  await b.shot("privacy-desktop");
  await b.js("localStorage.setItem('healall-visit','2026-12-01')"); await b.go("/login"); await b.key("a"); await sleep(1000);
  assert.equal(row(), "2,1"); ok("a returning browser counts for today only");
  assert.equal(calls(), 2); assert.equal(preflights(), 0); ok("one request per count, no permission check first");
  await b.quit();

  const phone = await open(390, 844);
  await phone.go("/"); await sleep(800); await phone.tap(); await sleep(1200);
  assert.equal(row(), "3,2"); ok("a tap on a phone counts");
  await phone.quit();

  const bot = await open(1366, 900, { person: false });
  await bot.go("/"); await sleep(800); await bot.key("a"); await sleep(1000);
  assert.equal(row(), "3,2"); ok("an automated browser isn't counted");
  await bot.quit();

  sql("update daily_visitors set visitors=48, new_visitors=48; insert into daily_visitors values ((now() at time zone 'Asia/Kolkata')::date - 40, 1190, 1190)");
  await sleep(31000); await fetch(WEB); await sleep(2500); await fetch(WEB);
  for (const w of [320, 390, 1366]) {
    const s = await open(w, w < 500 ? 844 : 900);
    await s.go("/"); await sleep(1200);
    const text = await s.js(line);
    assert.match(text, /48 visitors today/); assert.match(text, /1,238 visitors since \d+ November 2026/);
    assert.equal(await s.js("return document.documentElement.scrollWidth <= innerWidth"), true);
    await s.js("document.querySelector('.visitor-totals').scrollIntoView({block:'center'})"); await sleep(400);
    await s.shot(`home-${w}`);
    const logs = await s.js("return performance.getEntriesByType('resource').filter(e=>e.name.includes('/visits')).length");
    assert.equal(logs, 0);
    ok(`both totals show and fit at ${w} px`);
    await s.quit();
  }

  const admin = JSON.parse(readFileSync("admin.json"));
  for (const w of [390, 1366]) {
    const a = await open(w, 900);
    await a.go("/privacy-policy");
    await a.js(`localStorage.setItem('healall-auth', JSON.stringify({state:{accessToken:${JSON.stringify(admin.t)},user:{id:${JSON.stringify(admin.id)},name:'Asha Rao',roles:['admin'],verification_level:1}},version:0}))`);
    await a.go("/admin/analytics"); await sleep(2500);
    assert.match(await a.js("return document.querySelector('[aria-labelledby=visitors-title]')?.innerText ?? ''"), /1,238/);
    await a.js("document.querySelector('#visitors-title').scrollIntoView({block:'center'})"); await sleep(300);
    await a.shot(`admin-${w}`); ok(`admin totals at ${w} px`);
    await a.quit();
  }

  const down = await open(1366, 900);
  await down.go("/"); await sleep(500);
  execFileSync("sh", ["-c", "pkill -f '[u]vicorn app.main:app' || true"]); await sleep(500);
  await down.key("a"); await sleep(1500);
  assert.equal(await down.js("return localStorage.getItem('healall-visit')"), null);
  assert.equal(await down.js("return document.querySelector('.land__h1') !== null"), true); ok("with the server down the page works and the visit isn't lost");
  await down.quit();
  console.log("ALL PASS");
} finally { driver.kill(); }
