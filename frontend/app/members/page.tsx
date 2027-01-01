import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MembersPage } from "@/components/members/members-page";
import { MEMBERS_PAGE_OPEN } from "@/lib/data/members";

export const metadata: Metadata = { title: "Members · HealAll", robots: { index: false, follow: false } };

export default function Page() {
  if (!MEMBERS_PAGE_OPEN) notFound();
  return <MembersPage />;
}
