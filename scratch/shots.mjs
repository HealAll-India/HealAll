// Pictures at real phone widths, which Chrome's --window-size can't go down to.
import { writeFileSync, mkdirSync } from "node:fs";
mkdirSync("shots", { recursive: true });
const list = await (await fetch("http://127.0.0.1:9222/json/new?about:blank", { method: "PUT" })).json();
const ws = new WebSocket(list.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const waits = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { waits.get(d.id)?.(d.result ?? d.error); waits.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { waits.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
await send("Page.enable");
for (const [name, path] of [["home", "/"], ["login", "/login"]])
  for (const [size, width, height] of [["small", 360, 780], ["phone", 390, 844], ["desktop", 1366, 900]]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: size !== "desktop" });
    await send("Page.navigate", { url: `http://localhost:3000${path}` });
    await new Promise((r) => setTimeout(r, 3000));
    const info = await send("Runtime.evaluate", { returnByValue: true, expression: `JSON.stringify({w: document.documentElement.scrollWidth, links: [...document.querySelectorAll('.social-links__link')].map(a => { const b = a.getBoundingClientRect(); return [a.textContent, a.href, a.target, a.rel, Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; })})` });
    console.log(name, size, info.result?.value);
    const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.max(height, 1000), scale: 1 } });
    writeFileSync(`shots/${name}-${size}.png`, Buffer.from(data, "base64"));
  }
ws.close();
