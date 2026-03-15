import Link from "next/link";
import type { ReactNode } from "react";

import AdConsentSettings from "./ad-consent-settings";

type PublicSiteShellProps = {
  children: ReactNode;
  isConnected: boolean;
  appAccessEnabled: boolean;
};

const navigation = [
  { href: "/about", label: "About" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
];

export default function PublicSiteShell({
  children,
  isConnected,
  appAccessEnabled,
}: PublicSiteShellProps) {
  const appHref = appAccessEnabled
    ? isConnected
      ? "/app"
      : "/api/auth/spotify/login"
    : "/about";
  const appLabel = appAccessEnabled
    ? isConnected
      ? "Open App"
      : "Connect Spotify"
    : "App Access Paused";

  return (
    <div className="public-shell">
      <header className="public-nav">
        <Link className="public-brand" href="/">
          <span className="public-brand-mark" aria-hidden="true">
            SV
          </span>
          <span>Spotify Video Queue Sync</span>
        </Link>
        <nav className="public-nav-links" aria-label="Primary">
          {navigation.map((item) => (
            <Link key={item.href} href={item.href}>
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="public-nav-actions">
          <Link className="btn-secondary" href={appHref}>
            {appLabel}
          </Link>
        </div>
      </header>

      <main className="public-main">{children}</main>

      <footer className="public-footer">
        <div>
          <p className="public-footer-title">Public site</p>
          <p className="public-footer-copy">
            Informational pages are public. The synchronized media tool stays behind
            authentication at <code>/app</code>.
          </p>
        </div>
        <nav className="public-footer-links" aria-label="Footer">
          <Link href="/about">About</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href={appHref}>{appLabel}</Link>
        </nav>
        <AdConsentSettings />
      </footer>
    </div>
  );
}
