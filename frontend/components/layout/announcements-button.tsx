import Link from "next/link";
import { Megaphone } from "lucide-react";

import { isActive } from "./nav-config";

/** The megaphone in the top bar, on phones and wide screens, with how many are unread. */
export function AnnouncementsButton({ pathname, unread }: { pathname: string; unread: number | null }) {
  return (
    <Link
      href="/announcements"
      className="topbar__news"
      aria-label={unread ? `Announcements, ${unread} new` : "Announcements"}
      aria-current={isActive(pathname, "/announcements") ? "page" : undefined}
      title="Announcements"
    >
      <Megaphone size={24} aria-hidden="true" />
      {unread ? <span className="nav-count topbar__news-count" aria-hidden="true">{unread > 9 ? "9+" : unread}</span> : null}
    </Link>
  );
}
