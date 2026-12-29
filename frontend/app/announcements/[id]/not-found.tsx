import Link from "next/link";
import { Megaphone } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";

export default function NotFound() {
  return (
    <main className="docpage">
      <EmptyState
        Icon={Megaphone}
        title="This announcement isn't here any more"
        action={<Link href="/announcements" className="btn-primary">See all announcements</Link>}
      >
        The HealAll team may have taken it down, or the link may be missing a piece.
      </EmptyState>
    </main>
  );
}
