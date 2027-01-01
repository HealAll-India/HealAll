import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CommunityPage } from "@/components/community/community-page";
import { COMMUNITY_GROUP_LINK, COMMUNITY_IS_OPEN, whatsappInvite } from "@/lib/data/community";
import { publicPage } from "@/lib/seo";

export const metadata: Metadata = COMMUNITY_IS_OPEN
  ? publicPage({
      title: "Community · HealAll",
      description: "Join the HealAll community group on WhatsApp: what it's for, who it's for, and how to stay safe there.",
      path: "/community",
    })
  : {};

export default function Page() {
  const invite = whatsappInvite(COMMUNITY_GROUP_LINK);
  if (!invite) notFound();
  return <CommunityPage invite={invite} />;
}
