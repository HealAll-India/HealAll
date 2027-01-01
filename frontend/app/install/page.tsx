import { InstallGuide } from "@/components/pwa/install-guide";
import { publicPage } from "@/lib/seo";

export const metadata = publicPage({
  title: "Get the app · HealAll",
  description: "Add HealAll to your phone's home screen. No app store needed.",
  path: "/install",
});

export default function InstallPage() {
  return (
    <main className="install-page">
      <InstallGuide />
    </main>
  );
}
