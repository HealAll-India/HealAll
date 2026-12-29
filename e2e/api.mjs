// A stand-in for the API with made-up announcements.
import http from "node:http";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const long = "We are checking every part of HealAll before more people join. ".repeat(40);
const items = [
  [1, "HealAll will never ask you for money", "Nobody from HealAll will ask you to pay, in the app, by phone or in a chat.\n\nIf someone asks for money in our name, don't pay. Tell us at hello@healallindia.com."],
  [2, "A very long title that uses nearly every letter the form allows, so that we can see how it looks when it wraps many times", long],
  [3, "हीलऑल अब सबके लिए सुरक्षित और तैयार हो रहा है", "हम हर दिन काम कर रहे हैं ताकि सच में मदद करने वाले लोग यहाँ सुरक्षित रहें। क्षमा करें, थोड़ा समय और लगेगा। श्री कृष्ण कॉलोनी में मिलते हैं।"],
  [4, "What changed this week 🎉", "- Case pages are clearer\n- You choose who sees your address\n- Phone alerts work\n\nRead more at https://healallindia.com/changelog and tell us what you think."],
  [5, "W".repeat(120), "m".repeat(3000)],
  [6, "Hi all", "Thank you."],
  // The two public announcements on healallindia.com on Dec 29, word for word.
  [7, "HealAll will never ask you for money", "Our team will never ask you to pay or donate. If anyone asks for money in HealAll's name, don't pay, and report their request or message on HealAll.\n\nNever share an OTP with another member, even if they say it's for helping you."],
  [8, "We're making HealAll safe and ready for real help", "We want HealAll to be a place where people genuinely help each other, so we're working on safety first.\n\nAlready live:\n- Your exact address isn't shown on the feed. Helpers see it only after you accept them.\n- Abusive language is blocked in requests, comments and messages.\n- You can report or block someone from a chat.\n\nWe're still improving HealAll, and we'll share what's new here. If something looks wrong, tell us with Report an issue on the home page."],
].map(([n, title, body]) => ({ id: id(n), title, body, pinned: n === 1, created_at: new Date(Date.now() - n * 36e5).toISOString(), edited_at: n === 4 ? new Date().toISOString() : null, is_new: false }));
http.createServer((q, s) => {
  s.setHeader("Access-Control-Allow-Origin", q.headers.origin ?? "*"); s.setHeader("Access-Control-Allow-Credentials", "true"); s.setHeader("Access-Control-Allow-Headers", "content-type, authorization"); s.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE");
  if (q.method === "OPTIONS") return s.end();
  s.setHeader("content-type", "application/json");
  if (q.method === "POST" && q.url === "/v1/announcements") {
    let sent = "";
    q.on("data", (d) => (sent += d)).on("end", () => {
      const made = { id: id(100 + items.length), ...JSON.parse(sent), created_at: new Date().toISOString(), edited_at: null, is_new: false };
      items.splice(1, 0, made); // under the pinned one, as the API lists them
      s.statusCode = 201; s.end(JSON.stringify(made));
    });
    return;
  }
  if (q.method === "POST") { s.statusCode = 204; return s.end(); }
  if (q.url.startsWith("/v1/announcements/unread")) return s.end('{"unread":0}');
  if (q.url.startsWith("/v1/announcements")) return s.end(JSON.stringify({ items, page: 1, per_page: 50, total: items.length, has_next: false, latest_at: items[0].created_at }));
  s.statusCode = 404; s.end('{"detail":"Not Found"}');
}).listen(8000);
