import { publicPage } from "@/lib/seo";

// The page itself runs in the browser, so what search engines read is here.
export const metadata = publicPage({
  title: "Sign in · HealAll",
  description: "Sign in to HealAll with Google or a code sent to your email.",
  path: "/login",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
