import Link from "next/link";

import { COMMUNITY_IS_OPEN } from "@/lib/data/community";
import { WhatsAppIcon } from "./whatsapp-icon";

/** The home page card for the WhatsApp group. Renders nothing until the group link is set. */
export function HomeCommunity({ open = COMMUNITY_IS_OPEN }: { open?: boolean }) {
  if (!open) return null;

  return (
    <section className="hsec" aria-labelledby="home-community-title">
      <div className="hsec__card">
        <div className="hsec__head home-community">
          <div className="hsec__head-left">
            <span className="wa-chip"><WhatsAppIcon size={26} /></span>
            <div>
              <span className="hsec__pill">Community</span>
              <h2 id="home-community-title" className="hsec__title">Talk with us on WhatsApp</h2>
              <p className="hsec__sub">
                A group chat for people who care about helping others. See what it&apos;s for and how to stay safe, then join.
              </p>
            </div>
          </div>
          <Link href="/community" className="btn-primary">See the community page</Link>
        </div>
      </div>
    </section>
  );
}
