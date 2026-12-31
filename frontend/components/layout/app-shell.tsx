"use client";

import { useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSelectedLayoutSegments } from "next/navigation";
import { Plus } from "lucide-react";

import { WhatsAppLinkPrompt } from "@/components/auth/whatsapp-link-prompt";
import { WhatsAppIcon } from "@/components/community/whatsapp-icon";
import { logout } from "@/lib/api/auth";
import { forgetMembers } from "@/lib/api/members";
import type { LatestAnnouncement } from "@/lib/api/public";
import { ANNOUNCEMENTS_LIVE, ANNOUNCEMENTS_PUBLIC } from "@/lib/data/announcements";
import { COMMUNITY_IS_OPEN } from "@/lib/data/community";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { unsubscribeThisDevice } from "@/lib/push/web-push";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useWhatsAppStore } from "@/lib/stores/whatsapp-store";

import { AccountMenu } from "./account-menu";
import { AnnouncementNotice } from "./announcement-notice";
import { AnnouncementsButton } from "./announcements-button";
import { IdNotice } from "./id-notice";
import { NAV_BADGE_SR, PRIMARY_LINKS, isActive, isNewsNoticeHidden, isTabBarHidden, type NavBadgeKey } from "./nav-config";
import { TabBar } from "./tab-bar";
import { useAnnouncementCount } from "./use-announcement-count";
import { useRequestCount } from "./use-request-count";
import { useVerifyCount } from "./use-verify-count";

interface Props {
  /** The newest announcement, for the home page's HTML. */
  latestNews?: LatestAnnouncement | null;
  children: React.ReactNode;
}

export function AppShell({ children, latestNews = null }: Props) {
  const hydrated = useHydrated();
  const pathname = usePathname();
  // Which page this is, from the routes and not the address: when the live site
  // rebuilds the home page, usePathname() isn't "/" on the server.
  const isHome = useSelectedLayoutSegments()?.length === 0;
  const router = useRouter();
  const { accessToken, user, clearSession } = useAuthStore();

  const isAuthed = hydrated && Boolean(accessToken) && Boolean(user);
  const verifyCount = useVerifyCount(isAuthed ? accessToken : null, user?.verification_level ?? 0, pathname);
  const requestCount = useRequestCount(isAuthed ? accessToken : null, pathname);
  const newsCount = useAnnouncementCount(ANNOUNCEMENTS_LIVE && isAuthed ? accessToken : null, pathname);
  const showNews = ANNOUNCEMENTS_LIVE && hydrated && (isAuthed || ANNOUNCEMENTS_PUBLIC);
  // The home page is for visitors (members go on to the feed), so its HTML has
  // the notice already: arriving later, it would push the page down. Elsewhere
  // a member could be reading, and it waits until that's known.
  const firstNews = ANNOUNCEMENTS_LIVE && ANNOUNCEMENTS_PUBLIC && isHome ? latestNews : null;
  const badges: Partial<Record<NavBadgeKey, number | null>> = { verify: verifyCount, messages: requestCount };
  const showTabBar = isAuthed && !isTabBarHidden(pathname);

  // The API client dispatches `auth:expired` once the API confirms this
  // member's session is over and can't be renewed: clear it and go to /login.
  useEffect(() => {
    function onExpired() {
      if (!useAuthStore.getState().accessToken) return;
      // The token no longer works, so the API can't be told; unsubscribing
      // still stops this device getting the member's notifications.
      void unsubscribeThisDevice(null);
      clearSession();
      router.replace("/login?reason=expired");
    }
    window.addEventListener("auth:expired", onExpired);
    return () => window.removeEventListener("auth:expired", onExpired);
  }, [clearSession, router]);

  async function handleSignOut() {
    if (accessToken) {
      // First, while the token still works: a shared phone must stop getting
      // this member's notifications. Never throws, and gives up after a few seconds.
      await unsubscribeThisDevice(accessToken);
      try { await logout(accessToken); } catch { /* ignore */ }
    }
    clearSession();
    forgetMembers();
    // A number confirmed for this member must not be offered to the next one.
    useWhatsAppStore.setState({ message: null, proven: null });
    router.push("/login");
  }

  return (
    <>
      <a href="#main-content" className="skip-link">Skip to content</a>
      <header className="topbar">
        <div className="topbar__inner">
          <Link href={isAuthed ? "/feed" : "/"} className="topbar__brand" aria-label="HealAll home">
            <Image src="/heart-mark.png" alt="" width={32} height={32} className="topbar__mark" priority />
            <span className="topbar__wordmark">HealAll</span>
          </Link>

          {isAuthed ? (
            <nav className="topbar__nav" aria-label="Primary">
              {PRIMARY_LINKS.map(({ href, label, badge }) => {
                const active = isActive(pathname, href);
                const count = badge ? badges[badge] : null;
                return (
                  <Link key={href} href={href} className="topbar__link" aria-current={active ? "page" : undefined}>
                    {label}
                    {count && badge ? (
                      <>
                        <span className="sr-only">, </span>
                        <span className="nav-count">
                          {count > 99 ? "99+" : count}
                          <span className="sr-only"> {NAV_BADGE_SR[badge]}</span>
                        </span>
                      </>
                    ) : null}
                  </Link>
                );
              })}
            </nav>
          ) : null}

          <div className="topbar__actions">
            {COMMUNITY_IS_OPEN ? (
              <Link href="/community" className="topbar__community" aria-label="Community on WhatsApp" title="Community on WhatsApp">
                <WhatsAppIcon />
              </Link>
            ) : null}
            {showNews ? <AnnouncementsButton pathname={pathname} unread={newsCount} /> : null}
            {isAuthed && user ? (
              <>
                <Link href="/posts/new" className="btn-primary btn-sm topbar__ask">
                  <Plus size={18} strokeWidth={2.5} aria-hidden="true" /> Ask for help
                </Link>
                <AccountMenu user={user} onSignOut={handleSignOut} />
              </>
            ) : hydrated ? (
              <>
                <Link href="/login" className="btn-ghost btn-sm">Sign in</Link>
                <Link href="/signup" className="btn-primary btn-sm">Join</Link>
              </>
            ) : null}
          </div>
        </div>
      </header>
      {showNews || firstNews ? (
        <AnnouncementNotice
          key={isAuthed ? user?.id : "visitor"}
          token={isAuthed ? accessToken : null}
          unread={newsCount}
          hidden={isNewsNoticeHidden(pathname)}
          first={isAuthed ? null : firstNews}
        />
      ) : null}
      {isAuthed && user ? (
        <IdNotice
          key={`id-${user.id}`}
          unread={newsCount}
          verificationLevel={user.verification_level ?? 0}
          pathname={pathname}
          hidden={isNewsNoticeHidden(pathname)}
        />
      ) : null}

      <div id="main-content" tabIndex={-1} className={showTabBar ? "app-body app-body--tabbar" : "app-body"}>
        <WhatsAppLinkPrompt />
        {children}
        <footer className="app-footer">
          <div className="app-footer__inner">
            <span className="app-footer__copy">© 2026 HealAll</span>
            <Link href="/privacy-policy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/child-safety">Child safety</Link>
            <Link href="/#community-guidelines">Community guidelines</Link>
            {COMMUNITY_IS_OPEN ? <Link href="/community">Community</Link> : null}
            <Link href="/contributors">Contributors</Link>
            <Link href="/install">Get the app</Link>
            <Link href="/changelog">Changelog</Link>
            <a href="mailto:hello@healallindia.com">Contact</a>
          </div>
        </footer>
      </div>

      {showTabBar ? <TabBar pathname={pathname} badges={badges} /> : null}
    </>
  );
}
