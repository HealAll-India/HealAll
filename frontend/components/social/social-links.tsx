import Image from "next/image";
import Link from "next/link";

import { WhatsAppIcon } from "@/components/community/whatsapp-icon";
import { COMMUNITY_IS_OPEN } from "@/lib/data/community";
import { INSTAGRAM_LOGO, INSTAGRAM_URL } from "@/lib/data/social";

/** Meta's smallest size for the Instagram logo is 29 px; both logos share one size. */
const LOGO_SIZE = 30;

/**
 * HealAll on Instagram and WhatsApp. WhatsApp leads to the community page, which
 * says that phone numbers are visible in the group, and goes when that page does.
 */
export function SocialLinks({ communityIsOpen = COMMUNITY_IS_OPEN }: { communityIsOpen?: boolean }) {
  return (
    <nav className="social-links" aria-label="HealAll on social media">
      <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="social-links__link">
        <Image src={INSTAGRAM_LOGO} alt="" width={LOGO_SIZE} height={LOGO_SIZE} unoptimized />
        Instagram
      </a>
      {communityIsOpen ? (
        <Link href="/community" className="social-links__link">
          <WhatsAppIcon size={LOGO_SIZE} />
          WhatsApp
        </Link>
      ) : null}
    </nav>
  );
}
