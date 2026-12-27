import Link from "next/link";
import { Lock } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";

export function AuthRequired() {
  return (
    <div className="auth-required">
      <EmptyState
        Icon={Lock}
        title="Sign in to continue"
        action={
          <>
            <Link href="/login" className="btn-primary">Sign in</Link>
            <Link href="/signup" className="btn-ghost">Sign up</Link>
          </>
        }
      >
        Sign in to see requests from other members and offer help.
      </EmptyState>
    </div>
  );
}
