// Chrome through chromedriver's own HTTP interface, so no package is needed.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";

const SITE = "http://localhost:3000", API = "http://localhost:8000", DRIVER = "http://localhost:9515";
fs.mkdirSync("shots", { recursive: true });
const problems = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, body) {
  const res = await fetch(DRIVER + path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const { value } = await res.json();
  if (value?.error) throw new Error(`${path}: ${value.error} ${value.message}`);
  return value;
}

async function browser(width, height, phone) {
  const options = { args: ["--headless=new", "--no-sandbox", `--window-size=${width},${height}`, "--lang=en-IN"] };
  if (phone) options.mobileEmulation = { deviceMetrics: { width, height, pixelRatio: 2, touch: true }, userAgent: "Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36" };
  const { sessionId } = await call("POST", "/session", { capabilities: { alwaysMatch: { browserName: "chrome", "goog:chromeOptions": options } } });
  const s = `/session/${sessionId}`;
  const js = (script, ...args) => call("POST", `${s}/execute/sync`, { script, args });
  async function until(what, script, ...args) {
    for (let i = 0; i < 60; i++) {
      const got = await js(script, ...args).catch(() => null);
      if (got) return got;
      await sleep(250);
    }
    await shot("FAILED").catch(() => {});
    throw new Error(`waited for ${what}; page says: ${await js("return document.body.innerText.slice(0, 700)")}`);
  }
  const FIND = `const [kind, text] = arguments; return [...document.querySelectorAll(kind)].find(e => e.offsetParent && e.textContent.replace(/\\s+/g, " ").includes(text));`;
  const find = (kind, text) => until(`${kind} "${text}"`, FIND, kind, text);
  const click = async (kind, text) => { const e = await find(kind, text); await js("arguments[0].scrollIntoView({block:'center'})", e); await call("POST", `${s}/element/${Object.values(e)[0]}/click`, {}); };
  const type = async (selector, text) => {
    const e = await until(selector, "return document.querySelector(arguments[0])", selector);
    await call("POST", `${s}/element/${Object.values(e)[0]}/value`, { text });
  };
  async function shot(name) {
    await sleep(700);
    const over = await js("return document.documentElement.scrollWidth - innerWidth");
    if (over > 0) problems.push(`${name} scrolls sideways by ${over}`);
    const small = await js(`return [...document.querySelectorAll("main button, main a.btn-primary, main a.btn-ghost, .wa-prompt button")].filter(e => e.offsetParent && !e.closest(".prof-head") && e.getBoundingClientRect().height < 36).map(e => e.textContent)`);
    if (small.length) problems.push(`${name} small targets: ${small}`);
    fs.writeFileSync(`shots/${name}.png`, Buffer.from(await call("GET", `${s}/screenshot`), "base64"));
    console.log("shot", name);
  }
  return {
    js, until, find, click, type, shot,
    go: (path) => call("POST", `${s}/url`, { url: path.startsWith("http") ? path : SITE + path }),
    at: (path) => until(`address ${path}`, "return location.pathname === arguments[0]", path),
    text: (t) => until(`text "${t}"`, "return document.body.innerText.replace(/\\s+/g,' ').includes(arguments[0])", t),
    // The page thinks WhatsApp was opened; the link itself isn't followed.
    async openWhatsApp() {
      const text = await until("the message", "return document.querySelector('.wa-message')?.textContent");
      const href = await js("return [...document.querySelectorAll('main a')].find(a => a.textContent.includes('Open WhatsApp')).href");
      assert.equal(new URL(href).origin + new URL(href).pathname, "https://wa.me/919000099999");
      assert.equal(new URL(href).searchParams.get("text"), text);
      await js("addEventListener('click', e => { if (e.target.closest('a[href^=\"https://wa.me\"]')) e.preventDefault(); }, true)");
      await click("main a", "Open WhatsApp");
      return text;
    },
    quit: () => call("DELETE", s),
  };
}

/** What Meta's servers would do when someone presses send. */
async function phoneSends(text, from, userId) {
  const message = { id: "wamid.x", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text }, from_user_id: userId };
  if (from) message.from = from;
  const value = { messaging_product: "whatsapp", metadata: { display_phone_number: "919000099999", phone_number_id: "100000000000001" }, contacts: [{ profile: { name: "x" }, user_id: userId }], messages: [message] };
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value }] }] });
  const signature = "sha256=" + crypto.createHmac("sha256", "made-up-app-secret").update(body).digest("hex");
  const res = await fetch(`${API}/v1/webhooks/whatsapp`, { method: "POST", body, headers: { "X-Hub-Signature-256": signature } });
  assert.equal(res.status, 200);
}
const log = () => fs.readFileSync("/tmp/api.log", "utf8");
async function emailedCode(email) {
  await sleep(1500);
  return [...log().matchAll(new RegExp(`To: ${email} \\| Subject: (\\d{6}) is your`, "g"))].at(-1)[1];
}

// 1. Someone new, on a phone.
const a = await browser(390, 844, true);
await a.go("/login"); await a.find("a", "Continue with WhatsApp"); await a.shot("phone-1-sign-in");
await a.click("a", "Continue with WhatsApp"); await a.at("/whatsapp");
await a.find("main a", "Open WhatsApp"); await a.shot("phone-2-message");
let text = await a.openWhatsApp();
await a.text("Waiting for your message"); await a.shot("phone-3-waiting");
await phoneSends(text.split("Send this only")[0], "919000011111", "IN.1111");
await a.text("its words were changed"); await a.shot("phone-4-changed");
await a.js("location.reload()"); // as phones do
await a.text("Open WhatsApp again");
await phoneSends(text, "919000011111", "IN.1111");
await a.text("Your number is confirmed"); await a.shot("phone-5-confirmed");
await a.click("a", "join HealAll"); await a.at("/signup"); await a.text("Confirm your email once"); await a.shot("phone-6-join");
await a.click("a", "Sign up with email"); await a.at("/signup/otp");
await a.type("input[placeholder='HEAL-XXXXXX']", "HEAL-SAMPLE1");
await a.type("input[autocomplete='name']", "Asha Sample");
await a.type("input[type='email']", "asha@example.com");
assert.equal(await a.js("const p = document.querySelector('input[inputmode=tel]'); return p.value + p.readOnly"), "+919000011111true");
const pick = "const [i, v] = arguments; const s = document.querySelectorAll('.location-picker-row select')[i]; const o = [...s.options].find(o => !v ? o.value : o.text === v); if (!o) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value); s.dispatchEvent(new Event('change', { bubbles: true })); return true;";
await a.until("state", pick, 0, "Maharashtra"); await sleep(300); await a.until("city", pick, 1, "Pune");
await a.js("document.querySelectorAll('.auth-check--consent input').forEach(c => { if (!c.checked) c.click(); })");
await a.shot("phone-7-form");
await a.click("main button", "Create account"); await a.at("/verify-otp");
const code = await emailedCode("asha@example.com");
for (let i = 0; i < 6; i++) await a.type(`form input:nth-of-type(${i + 1})`, code[i]);
await a.click("button", "Verify"); await a.at("/feed");
await a.find(".wa-prompt button", "Yes, both are mine"); await a.shot("phone-8-ask-to-link");
await a.click(".wa-prompt button", "Yes, both are mine"); await a.text("You can sign in with WhatsApp from now on");
await a.click(".wa-prompt button", "OK");
await a.go("/profile"); await a.text("WhatsApp on +919000011111 can sign in");
await a.js("document.querySelector('#prof-whatsapp-title').scrollIntoView({block:'center'})"); await a.shot("phone-9-profile");

// 2. The same person, signed out, comes back with WhatsApp alone.
await a.js("localStorage.clear(); sessionStorage.clear()");
await a.go("/login"); await a.click("a", "Continue with WhatsApp");
text = await a.openWhatsApp(); await phoneSends(text, "919000011111", "IN.1111"); await a.at("/feed");
assert.equal(await a.js("return JSON.parse(localStorage['healall-auth']).state.user.name"), "Asha Sample");
assert.equal((log().match(/New sign-in to your HealAll account/g) ?? []).length, 0, "a known browser isn't reported");

// 3. Another browser: signed in, reported by email, then "this wasn't me".
const b = await browser(1366, 850, false);
await b.go("/login"); await b.find("a", "Continue with WhatsApp"); await b.shot("desktop-1-sign-in");
await b.click("a", "Continue with WhatsApp"); await b.find("main a", "Open WhatsApp"); await b.shot("desktop-2-message");
text = await b.openWhatsApp(); await phoneSends(text, "919000011111", "IN.1111"); await b.at("/feed");
await sleep(1000);
const undo = [...log().matchAll(/https:\/\/healallindia\.com(\/whatsapp-not-me#[^"\s]+)/g)].at(-1)[1];
assert.match(log(), /New sign-in to your HealAll account/);
await b.go(undo); await b.shot("desktop-3-not-me"); await b.click("main button", "sign out everywhere");
await b.text("Your account is safe again"); await b.shot("desktop-4-safe");
await b.go("/login"); await b.click("a", "Continue with WhatsApp");
text = await b.openWhatsApp(); await phoneSends(text, "919000011111", "IN.1111");
await b.text("Your number is confirmed");
await b.quit();

// 4. A current member sets it up from the profile, after signing in by email.
const c = await browser(360, 740, true);
await c.go("/login"); await c.type("#login-id", "meera@example.com"); await c.click("main button", "Send code");
await c.find("main button", "Resend"); await c.type("#login-code", await emailedCode("meera@example.com"));
await c.click("main button[type=submit]", "Sign in"); await c.at("/feed");
await c.go("/profile"); await c.click("main a", "Set up WhatsApp"); await c.at("/whatsapp");
text = await c.openWhatsApp(); assert.match(text, /m\*\*\*@example\.com/); await c.shot("phone-10-set-up");
await phoneSends(text, "919000022222", "IN.2222"); await c.text("WhatsApp is set up"); await c.shot("phone-11-set-up-done");
await c.quit();

// 5. Someone who hides their number.
const d = await browser(320, 640, true);
await d.go("/whatsapp"); text = await d.openWhatsApp(); await phoneSends(text, null, "IN.3333");
await d.text("We couldn't see your number"); await d.shot("small-12-hidden");
await d.quit(); await a.quit();

console.log("problems:", problems);
assert.deepEqual(problems, []);
console.log("ALL GOOD");
