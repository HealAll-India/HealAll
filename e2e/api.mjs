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
].map(([n, title, body]) => ({ id: id(n), title, body, pinned: n === 1, created_at: new Date(Date.now() - n * 36e5).toISOString(), edited_at: n === 4 ? new Date().toISOString() : null, is_new: false }));
http.createServer((q, s) => {
  s.setHeader("Access-Control-Allow-Origin", q.headers.origin ?? "*"); s.setHeader("Access-Control-Allow-Credentials", "true"); s.setHeader("Access-Control-Allow-Headers", "*, content-type, authorization");
  if (q.method === "OPTIONS") return s.end();
  s.setHeader("content-type", "application/json");
  if (q.url.startsWith("/v1/announcements")) return s.end(JSON.stringify({ items, page: 1, per_page: 50, total: items.length, has_next: false, latest_at: items[0].created_at }));
  s.statusCode = 404; s.end('{"detail":"Not Found"}');
}).listen(8000);
