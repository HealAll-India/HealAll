import type { Metadata, Viewport } from "next";
import { Fraunces, Noto_Sans } from "next/font/google";
import "./globals.css";
import { AppShell } from "@/components/layout/app-shell";
import GoogleAuthProvider from "@/components/GoogleAuthProvider";
import { FreshVersion } from "@/components/pwa/fresh-version";
import { PwaSetup } from "@/components/pwa/pwa-setup";
import { getLatestAnnouncement } from "@/lib/api/public";
import { isRecentNews } from "@/lib/data/announcements";
import { CountVisit } from "@/components/visitors/count-visit";
import { SpeedInsights } from "@vercel/speed-insights/next";

// Self-hosted at build time (CSP-safe: no request to Google at runtime).
// Noto Sans ships Devanagari in the same family; next/font emits a
// unicode-range per subset, so the Devanagari file only downloads when
// Hindi text is actually on the page.
const notoSans = Noto_Sans({
  // Loaded with every page. The other subsets, Devanagari included, stay in the
  // stylesheet and download when a page has their letters.
  subsets: ["latin"],
  weight: "variable",
  display: "swap",
  variable: "--font-noto-sans-face",
});

// Display face for page titles only — one static weight keeps it small.
const fraunces = Fraunces({
  subsets: ["latin"],
  weight: "600",
  display: "swap",
  variable: "--font-fraunces-face",
});

export const metadata: Metadata = {
  title: "HealAll: Helping in Any Way Possible",
  description: "India's invite-only mutual-aid community. Ask for help or offer it: medicine, shelter, food, mentorship and more.",
  icons: {
    icon: [
      { url: "/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-64.png", sizes: "64x64", type: "image/png" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    apple: [
      { url: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
    shortcut: "/favicon-32.png",
  },
  applicationName: "HealAll",
  // Home-screen app on iPhone (the manifest covers Android and desktop).
  appleWebApp: { capable: true, title: "HealAll", statusBarStyle: "default" },
  metadataBase: new URL("https://healallindia.com"),
  openGraph: {
    title: "HealAll: Helping in Any Way Possible",
    description: "India's invite-only mutual-aid community.",
    siteName: "HealAll",
    locale: "en_IN",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#FFFFFF",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const latest = await getLatestAnnouncement();
  const latestNews = latest && isRecentNews(latest) ? latest : null;

  return (
    <html lang="en-IN" className={`${notoSans.variable} ${fraunces.variable}`}>
      <body>
        <GoogleAuthProvider>
          <AppShell latestNews={latestNews}>{children}</AppShell>
        </GoogleAuthProvider>
        <SpeedInsights />
        <PwaSetup />
        <FreshVersion />
        <CountVisit />
      </body>
    </html>
  );
}
