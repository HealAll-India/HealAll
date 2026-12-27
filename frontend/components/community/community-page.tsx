import Link from "next/link";
import { Eye, HandCoins, HeartHandshake, IdCard, LogOut, Megaphone, MessagesSquare, PhoneCall, ShieldCheck } from "lucide-react";

import { WhatsAppIcon } from "./whatsapp-icon";

const PURPOSE = [
  { Icon: HeartHandshake, title: "Meet others who help", text: "Get to know people across India who want to show up for their neighbours." },
  { Icon: Megaphone, title: "Hear what's new", text: "Follow what we're building and what changes on HealAll." },
  { Icon: MessagesSquare, title: "Tell us what to fix", text: "Share ideas and problems, so HealAll works better for the people who need it." },
];

const SAFETY = [
  { Icon: HandCoins, title: "Never send money", text: "HealAll will never ask you for money. If someone in the group does, in our name or their own, don't pay." },
  { Icon: IdCard, title: "Keep private details private", text: "Don't post your Aadhaar, bank details, one-time codes or home address. Don't post anyone else's either." },
  { Icon: ShieldCheck, title: "Being in the group isn't proof", text: "Nobody is verified by HealAll just because they're in the chat. Meet in public places, and tell someone you trust." },
  { Icon: LogOut, title: "Leave or block whenever you like", text: "WhatsApp lets you block or report a person, and leave the group at any time. HealAll's own report button doesn't reach the group." },
];

/** What the WhatsApp group is for, how to stay safe there, and the way in. */
export function CommunityPage({ invite }: { invite: string }) {
  return (
    <main className="community">
      <header className="community__hero">
        <div>
          <span className="hsec__pill">Community</span>
          <h1 className="community__title">Help is easier together</h1>
          <p className="community__lead">
            Join the HealAll community group on WhatsApp: a place to talk with people who care about helping others.
          </p>
          <p className="community__who">
            It&apos;s for adults, 18 and over. You don&apos;t need a HealAll account, and joining the group doesn&apos;t
            give you one: HealAll itself is still <Link href="/signup">by invite</Link>.
          </p>
        </div>

        <section className="community__join" aria-labelledby="join-title">
          <h2 id="join-title" className="community__join-title">
            <span className="wa-chip"><WhatsAppIcon size={26} /></span>
            Before you join
          </h2>
          <p id="join-number" className="community__notice">
            <Eye size={20} aria-hidden="true" />
            <span><strong>Others in the group will see your phone number.</strong> That&apos;s how WhatsApp groups work, and we can&apos;t hide it.</span>
          </p>
          <a
            href={invite}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary btn-lg btn-block"
            aria-describedby="join-number"
          >
            Join on WhatsApp
          </a>
          <p className="community__small">Opens WhatsApp. HealAll isn&apos;t run or endorsed by WhatsApp.</p>
        </section>
      </header>

      <section aria-labelledby="for-title">
        <h2 id="for-title" className="community__heading">What the group is for</h2>
        <ul className="community__grid community__grid--three">
          {PURPOSE.map(({ Icon, title, text }) => (
            <li key={title} className="community__card">
              <span className="community__icon"><Icon size={22} aria-hidden="true" /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <p className="community__urgent">
        <PhoneCall size={22} aria-hidden="true" />
        <span>
          <strong>In an emergency, call <a href="tel:112">112</a>.</strong> The group chat isn&apos;t watched round the clock.
        </span>
      </p>

      <section aria-labelledby="safe-title">
        <h2 id="safe-title" className="community__heading">Stay safe in the group</h2>
        <ul className="community__grid">
          {SAFETY.map(({ Icon, title, text }) => (
            <li key={title} className="community__card community__card--row">
              <span className="community__icon"><Icon size={22} aria-hidden="true" /></span>
              <div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <p className="community__foot">
        Please also read our <Link href="/#community-guidelines">Community guidelines</Link> and{" "}
        <Link href="/child-safety">Child safety standards</Link>. Something wrong in the group? Email{" "}
        <a href="mailto:hello@healallindia.com?subject=WhatsApp%20group">hello@healallindia.com</a>.
      </p>
    </main>
  );
}
