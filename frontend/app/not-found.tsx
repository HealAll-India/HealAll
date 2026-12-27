import type { Metadata } from "next";
import Link from "next/link";
import { Compass } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = {
  title: "Page not found · HealAll"
};

export default function NotFound() {
  return (
    <main className="docpage">
      <EmptyState
        Icon={Compass}
        title="We couldn't find that page"
        action={
          <>
            <Link href="/feed" className="btn-primary">
              Open requests
            </Link>{" "}
            <Link href="/" className="btn-secondary">
              HealAll home
            </Link>
          </>
        }
      >
        The link may be old, or the page may have moved.
      </EmptyState>
    </main>
  );
}
