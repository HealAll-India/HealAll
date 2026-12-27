"use client";

import { useEffect } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";

export default function RouteError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="docpage">
      <EmptyState
        Icon={TriangleAlert}
        title="Something went wrong on this page"
        action={
          <>
            <button type="button" className="btn-primary" onClick={reset}>
              Try again
            </button>{" "}
            <Link href="/feed" className="btn-secondary">
              Open requests
            </Link>
          </>
        }
      >
        Your data is safe. Try again, and if it keeps happening, tell us at hello@healallindia.com.
      </EmptyState>
    </main>
  );
}
