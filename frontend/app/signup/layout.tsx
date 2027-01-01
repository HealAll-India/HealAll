import { publicPage } from "@/lib/seo";

// The page itself runs in the browser, so what search engines read is here.
export const metadata = publicPage({
  title: "Join HealAll",
  description: "Join HealAll, India's mutual-aid community for people aged 18 and over, with Google or a code sent to your email.",
  path: "/signup",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
