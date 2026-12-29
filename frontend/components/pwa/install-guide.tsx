"use client";

import { useState } from "react";
import { CircleCheck, Download, EllipsisVertical, Share, Smartphone, SquarePlus } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { APP_DOWNLOADS, type AppDownloads } from "@/lib/data/app-downloads";
import { useHydrated } from "@/lib/hooks/use-hydrated";

import { promptInstall, useInstallState, type InstallOutcome } from "./install-state";

/**
 * /install: one clear way to get HealAll on this phone.
 *
 * Android: the Play listing, else the signed APK, else the browser's own
 * install. iPhone: the App Store listing, else Add to Home Screen (Apple only
 * lets websites install apps in the EU, so there's never a download button).
 * A computer gets the browser's install if it offers one, and the steps for
 * each phone.
 */
export function InstallGuide({ downloads = APP_DOWNLOADS }: { downloads?: AppDownloads }) {
  const hydrated = useHydrated();
  const { canPrompt, justInstalled, standalone, platform } = useInstallState();
  const [outcome, setOutcome] = useState<InstallOutcome | null>(null);

  async function install() {
    setOutcome(await promptInstall());
  }

  const promptButton = canPrompt ? (
    <button type="button" className="install-cta" onClick={() => void install()}>
      <Download size={20} aria-hidden="true" /> Install HealAll
    </button>
  ) : null;

  let body: React.ReactNode;
  if (!hydrated) {
    body = null;
  } else if (standalone) {
    body = <Done>You&apos;re already using the HealAll app.</Done>;
  } else if (justInstalled) {
    body = <Done>HealAll is on your home screen. Open it from there next time.</Done>;
  } else if (platform === "android") {
    if (downloads.play) {
      body = <StoreLink href={downloads.play}>Get it on Google Play</StoreLink>;
    } else if (downloads.apk) {
      body = (
        <>
          <a className="btn-primary install-cta" href={downloads.apk} rel="noopener">
            <Download size={20} aria-hidden="true" /> Download the Android app
          </a>
          <p className="install-note">
            When it has downloaded, open the file and tap <strong>Install</strong>. Android may ask you once to
            allow installs from your browser.
          </p>
        </>
      );
    } else {
      body = promptButton ?? <AndroidSteps />;
    }
  } else if (platform === "ios") {
    body = downloads.appStore ? (
      <StoreLink href={downloads.appStore}>Get it on the App Store</StoreLink>
    ) : (
      <IosSteps />
    );
  } else {
    body = (
      <>
        {promptButton}
        <OnYourPhone downloads={downloads} />
      </>
    );
  }

  return (
    <div className="install">
      <PageHeader
        title="Get the HealAll app"
        subtitle="Open HealAll from your home screen like any other app. It's the same account, requests and messages as the website."
      />
      <div aria-live="polite" className="install-body">{body}</div>
      {outcome === "dismissed" ? (
        <p className="install-note">No problem. You can install it from this page any time.</p>
      ) : null}
      <p className="install-note">
        On a shared phone? Sign out from the account menu when you&apos;re done, just as on the website.
      </p>
    </div>
  );
}

function StoreLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a className="btn-primary install-cta" href={href} target="_blank" rel="noopener noreferrer">
      <Download size={20} aria-hidden="true" /> {children}
    </a>
  );
}

function AndroidSteps() {
  return (
    <ol className="install-steps">
      <li>
        <EllipsisVertical size={20} aria-hidden="true" />
        <span>
          In Chrome, tap the <strong>⋮</strong> menu at the top right.
        </span>
      </li>
      <li>
        <SquarePlus size={20} aria-hidden="true" />
        <span>
          Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>, then tap <strong>Install</strong>.
        </span>
      </li>
    </ol>
  );
}

function IosSteps() {
  return (
    <ol className="install-steps">
      <li>
        <Share size={20} aria-hidden="true" />
        <span>
          In <strong>Safari</strong>, tap the <strong>⋯</strong> menu next to the address, then <strong>Share</strong>. If
          you see a <strong>Share</strong> button, tap that.
        </span>
      </li>
      <li>
        <SquarePlus size={20} aria-hidden="true" />
        <span>
          Choose <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>. Not listed? Scroll down to{" "}
          <strong>Edit Actions</strong> and add it.
        </span>
      </li>
    </ol>
  );
}

/** On a computer: how to get the app on each kind of phone. */
function OnYourPhone({ downloads }: { downloads: AppDownloads }) {
  const android = downloads.play
    ? "Get it on Google Play."
    : downloads.apk
      ? "Download the Android app from this page."
      : "Open this page in Chrome and tap Install HealAll, or choose Install app from the ⋮ menu.";
  const iphone = downloads.appStore
    ? "Get it on the App Store."
    : "Open this page in Safari, tap Share (it may be in the ⋯ menu), then Add to Home Screen.";
  return (
    <section className="install-phones" aria-labelledby="install-phones-title">
      <h2 id="install-phones-title" className="install-phones__title">
        <Smartphone size={18} aria-hidden="true" /> On your phone, go to healallindia.com/install
      </h2>
      <ul className="install-steps">
        <li>
          <span>
            <strong>Android:</strong> {android}
          </span>
        </li>
        <li>
          <span>
            <strong>iPhone:</strong> {iphone}
          </span>
        </li>
      </ul>
    </section>
  );
}

function Done({ children }: { children: React.ReactNode }) {
  return (
    <div className="notice notice--success" role="status">
      <CircleCheck size={18} aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}
