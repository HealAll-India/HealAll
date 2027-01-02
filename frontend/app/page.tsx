import Link from "next/link";
import { AuthRedirect } from "@/components/auth/auth-redirect";
import { HomeCommunity } from "@/components/community/home-community";
import { ReportIssueFab } from "@/components/feedback/report-issue-fab";
import { HomeAbout } from "@/components/landing/home-about";
import { HomeGetApp } from "@/components/landing/home-get-app";
import { LiveStats } from "@/components/landing/live-stats";
import { LiveFeedHeadCount, LiveImpactStrip } from "@/components/landing/live-impact-strip";
import { JsonLd } from "@/components/seo/json-ld";
import { SocialLinks } from "@/components/social/social-links";
import { HomeVideos } from "@/components/videos/home-videos";
import { INSTAGRAM_URL } from "@/lib/data/social";
import { YOUTUBE_URL } from "@/lib/data/videos";
import { publicPage } from "@/lib/seo";

const SITE_URL = "https://healallindia.com";

export const metadata = publicPage({
  title: "HealAll: Helping in Any Way Possible",
  description:
    "India's mutual-aid community. Ask for help or offer it: medicine, shelter, food, mentorship and more.",
  path: "/",
});

const LANDING_JSON_LD = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    "name": "HealAll",
    "url": SITE_URL,
    "logo": `${SITE_URL}/favicon-512.png`,
    "description":
      "India's mutual-aid community. Neighbours helping each other with blood, medicine, shelter, food, fees, and mentorship.",
    "areaServed": { "@type": "Country", "name": "India" },
    "sameAs": [
      "https://github.com/HealAll-India/HealAll",
      INSTAGRAM_URL,
      YOUTUBE_URL
    ]
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "name": "HealAll",
    "url": SITE_URL,
    "inLanguage": "en-IN"
  }
];

// Force ISR at the page level. Without this Next prerenders the landing
// once at build time and the Vercel CDN serves it indefinitely — the
// async RSC children alone do NOT propagate their revalidate=30 to the
// page route, so 47/184/19 mock stats stuck around even after the live
// components landed. The numbers themselves are kept longer, in
// lib/api/public.ts: 30s is how soon the page recovers when the API was down.
export const revalidate = 30;

// Community Guidelines PDF is self-hosted under `frontend/public/`.
// Previously we embedded the Drive `/file/d/<id>/preview` URL, but Drive
// now serves its own `Content-Security-Policy: frame-ancestors
// https://drive.google.com` on that iframe, which blocks every third-party
// embed (including ours) and falls back to a chrome-error frame in
// devtools. Serving the same PDF same-origin sidesteps the CSP entirely
// and renders inline via the native browser PDF viewer.
const GUIDELINES_PDF = "/community-guidelines.pdf";
const GUIDELINES_PDF_VIEW = GUIDELINES_PDF;
const GUIDELINES_PDF_PREVIEW = GUIDELINES_PDF;
const GUIDELINES_PDF_DOWNLOAD = GUIDELINES_PDF;

const CATEGORIES = [
  { emoji: "🆘", label: "Urgent",     color: "#e11d48", bg: "#fff1f2" },
  { emoji: "🤗", label: "Support",    color: "#f59e0b", bg: "#fef3c7" },
  { emoji: "🎓", label: "Mentorship", color: "#2563eb", bg: "#eff6ff" },
  { emoji: "🔧", label: "Skills",     color: "#16a34a", bg: "#f0fdf4" },
  { emoji: "🧭", label: "Navigate",   color: "#7c3aed", bg: "#faf5ff" },
  { emoji: "🤝", label: "On Ground",  color: "#d97706", bg: "#fffbeb" },
];

export default function HomePage() {
  return (
    <main className="home">
      <JsonLd data={LANDING_JSON_LD} id="ld-landing" />
      <AuthRedirect />

      {/* ── Editorial Hero ── */}
      <section className="land">
        <div className="land__bg" />
        <div className="land__grid">
          {/* Left: headline + CTAs */}
          <div>
            <span className="land__eyebrow">🇮🇳 Made for India · 18 and over</span>
            <h1 className="land__h1">
              Real neighbours.<br />
              <span className="grad">Real help.</span><br />
              Right when you need it.
            </h1>
            <p className="land__lede">
              HealAll is India&apos;s mutual-aid community. Blood, medicine, shelter, food, fees, mentorship. Neighbours showing up for each other.
            </p>
            <div className="land__ctas">
              <Link href="/signup">
                <button className="btn-lg">Join HealAll →</button>
              </Link>
              <Link href="/login">
                <button className="ghost btn-lg">Sign in</button>
              </Link>
            </div>
            <div className="land__lock"><span aria-hidden="true">🔒</span><span>Free, and for people 18 and over. Questions? Write to <a href="mailto:hello@healallindia.com">hello@healallindia.com</a>.</span></div>

            <SocialLinks />

            <LiveStats />

            <div className="land__pillrow">
              {CATEGORIES.map(c => (
                <span key={c.label} style={{
                  display: "inline-flex", alignItems: "center", gap: "5px",
                  background: "#fff", color: c.color,
                  fontSize: "11px", fontWeight: 700,
                  padding: "5px 11px", borderRadius: "9999px",
                  boxShadow: "inset 0 0 0 1px var(--border-strong)",
                }}>
                  {c.emoji} {c.label}
                </span>
              ))}
            </div>
          </div>

          {/* Right: who sees requests, and the live totals */}
          <div className="land__device">
            <div className="land__feed">
              <div className="land__feed-head">
                <div className="logo-mark" style={{ width: 28, height: 28, borderRadius: 8 }} aria-hidden="true" />
                <span className="land__feed-title">Help requests</span>
                <LiveFeedHeadCount />
              </div>
              <div className="land__members">
                <strong>Only members see requests</strong>
                <p>They come from real people in need, so they aren&apos;t shown on this page.</p>
                <Link href="/login">Sign in to see who needs help</Link>
              </div>
              <LiveImpactStrip />
            </div>
          </div>
        </div>

        {/* How it works */}
        <div className="land__how">
          {[
            { step: "Step 1", big: "👋", title: "Join for free", text: "Sign up with Google or your email, with your real name and city. Look around and ask for help. To comment, chat and help others, add an invite code." },
            { step: "Step 2", big: "🆘", title: "Ask for what you need", text: "Be specific. Blood by 6 PM. Insulin by Tuesday. Shelter for a week. Verified members nearby see it instantly." },
            { step: "Step 3", big: "🤝", title: "Help shows up", text: "Real people offering real help. DM, coordinate, get it done. Then pay it forward when it's your turn." },
          ].map(h => (
            <div key={h.title} className="howcard">
              <div className="howcard__step">{h.step}</div>
              <div className="howcard__big">{h.big}</div>
              <h2 className="howcard__title">{h.title}</h2>
              <p className="howcard__text">{h.text}</p>
            </div>
          ))}
        </div>
      </section>

      <HomeAbout />
      <HomeVideos />
      <HomeCommunity />
      <HomeGetApp />

      {/* ── Community Guidelines ── */}
      <section id="community-guidelines" className="hsec">
        <div className="hsec__card">

          <div className="hsec__head">
            <div className="hsec__head-left">
              <div className="hsec__icon">📜</div>
              <div>
                <span className="hsec__pill">Read before joining</span>
                <h2 className="hsec__title">Community Guidelines</h2>
                <p className="hsec__sub">
                  Four principles up top, and the full PDF below for anyone who wants every word.
                </p>
              </div>
            </div>
            <a
              href={GUIDELINES_PDF_VIEW}
              target="_blank"
              rel="noopener noreferrer"
              className="hsec__cta"
            >
              Open PDF ↗
            </a>
          </div>

          {/* 4-card horizontal scroll preview */}
          <div className="pdf-scroll" role="region" aria-label="Guidelines preview cards">
            <div className="pdf-scroll__rail">
              {[
                { n: "01 · Identity", title: "Be a verified neighbour", intro: "Trust starts with who you are. Show your real name, your real city.", bullets: ["One account per person, no anonymous handles.", "Verified members get the ✓ pill. L2 / L3 unlock more.", "Pretending to be someone else gets an account removed."] },
                { n: "02 · Honesty",  title: "Help honestly",           intro: "Offering help is a commitment. Don't ghost. Don't promise what you can't deliver.", bullets: ["Reply to DMs within 24 hours or remove your offer.", "No money requests until trust is built.", "Report any pressure tactics. We act fast."] },
                { n: "03 · Safety",   title: "Money & meetings",        intro: "HealAll never asks for payment on your behalf. Verify before sending money.", bullets: ["Meet first responders in public, daylight if possible.", "Keep receipts and screenshots of every transfer.", "Flag off-platform payment pressure immediately."] },
                { n: "04 · Conduct",  title: "Keep it human",           intro: "We're a neighbourhood, not a startup. Speak how you would in a WhatsApp group.", bullets: ["No solicitation, no proselytising, no political campaigns.", "No mass DMs. Quality over volume.", "Disagree without being a jerk. Block, don't escalate."] },
              ].map((p) => {
                const descId = `pdf-page-desc-${p.n.split(" ")[0]}`;
                return (
                  <div
                    key={p.n}
                    className="pdf-page"
                    role="group"
                    tabIndex={0}
                    aria-label={`Preview: ${p.title}`}
                    aria-describedby={descId}
                  >
                    <span id={descId} className="sr-only">
                      Preview of guideline {p.n}: {p.title}. Scroll down to the embedded viewer to read the full PDF.
                    </span>
                    <div className="pdf-page__bar" />
                    <div className="pdf-page__num">{p.n}</div>
                    <h3>{p.title}</h3>
                    <p>{p.intro}</p>
                    <ul>{p.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Full PDF viewer */}
          <div className="pdf-viewer">
            <div className="pdf-viewer__bar">
              <span className="pdf-viewer__title">HealAll · Community Guidelines v1.1</span>
              <span className="pdf-viewer__page-indicator">Embedded PDF · scroll to read</span>
              <span className="pdf-viewer__controls">
                <a className="pdf-viewer__btn" href={GUIDELINES_PDF_VIEW} target="_blank" rel="noopener noreferrer" aria-label="Open in new tab">↗</a>
                <a className="pdf-viewer__btn" href={GUIDELINES_PDF_DOWNLOAD} download="HealAll-Community-Guidelines.pdf" aria-label="Download PDF">↓</a>
              </span>
            </div>
            {/* Desktop: inline iframe. Mobile browsers (iOS Safari/Chrome,
                Android Chrome) refuse to render a PDF inside an iframe and
                show a blank box — so the iframe is hidden below 768px via CSS
                and the tap-to-open card below is shown instead. */}
            <iframe
              className="pdf-viewer__frame"
              src={GUIDELINES_PDF_PREVIEW}
              title="HealAll Community Guidelines"
              loading="lazy"
            />
            <a
              className="pdf-viewer__mobile"
              href={GUIDELINES_PDF_VIEW}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="pdf-viewer__mobile-icon" aria-hidden="true">📄</span>
              <span className="pdf-viewer__mobile-text">
                <strong>Open Community Guidelines</strong>
                <span>Tap to read the full PDF (10 pages)</span>
              </span>
              <span className="pdf-viewer__mobile-cta" aria-hidden="true">Open ↗</span>
            </a>
          </div>

          <div className="hsec__foot">
            <span className="hsec__note">📌 These guidelines apply to all members · HealAll v1.0</span>
            <a
              href={GUIDELINES_PDF_DOWNLOAD}
              download="HealAll-Community-Guidelines.pdf"
              className="hsec__foot-link"
            >
              Download ↓
            </a>
          </div>

        </div>
      </section>

      {/* ── Developer Contribution ── */}
      <section className="hsec">
        <div className="hsec__card">

          <div className="hsec__head">
            <div className="hsec__head-left">
              <div className="hsec__icon hsec__icon--dark">🛠️</div>
              <div>
                <span className="hsec__pill hsec__pill--dark">Open source</span>
                <h2 className="hsec__title">Contribute as a Developer</h2>
                <p className="hsec__sub">
                  HealAll is built in the open by neighbours, for neighbours. Fork it, open an issue, or ship a PR.
                </p>
              </div>
            </div>
            <a
              href="https://github.com/HealAll-India/HealAll"
              target="_blank"
              rel="noopener noreferrer"
              className="hsec__cta hsec__cta--dark"
            >
              View on GitHub ↗
            </a>
          </div>

          <div className="hsec__body">
            <div className="contrib-col">
              <p className="contrib-col__label">🔧 Tech stack</p>
              {[
                { ico: "⚡",  name: "FastAPI + SQLAlchemy", sub: "Python 3.12, async" },
                { ico: "⚛️", name: "Next.js 16 + React 19", sub: "TypeScript, App Router" },
                { ico: "🐘", name: "PostgreSQL + Redis",    sub: "Neon, Upstash" },
                { ico: "🚀", name: "AWS Lambda + Vercel",   sub: "API in Mumbai, web on Vercel" },
              ].map((item) => (
                <div key={item.name} className="stack-item">
                  <span className="stack-item__ico">{item.ico}</span>
                  <div>
                    <div className="stack-item__name">{item.name}</div>
                    <div className="stack-item__sub">{item.sub}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="contrib-col">
              <p className="contrib-col__label">🌱 Contribution areas</p>
              {[
                { ico: "🎨", label: "Frontend UI & UX",   tone: "green"  },
                { ico: "⚙️", label: "API features",        tone: "blue"   },
                { ico: "🧪", label: "Tests & coverage",    tone: "purple" },
                { ico: "📝", label: "Docs & translations", tone: "orange" },
              ].map((area) => (
                <div key={area.label} className={`area-item area-item--${area.tone}`}>
                  <span>{area.ico}</span>
                  <span>{area.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="hsec__foot">
            <span className="hsec__note">⭐ Fork · open an issue · ship a PR</span>
            <a
              href="https://github.com/HealAll-India/HealAll/blob/main/README.md"
              target="_blank"
              rel="noopener noreferrer"
              className="hsec__foot-link"
            >
              Read README.md →
            </a>
          </div>

        </div>
      </section>

      <ReportIssueFab />
    </main>
  );
}
