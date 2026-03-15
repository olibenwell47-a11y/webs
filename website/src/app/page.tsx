import Link from "next/link";

import PublicAdSlot from "@/components/public-ad-slot";
import PublicSiteShell from "@/components/public-site-shell";
import { isSyncAppPublicAccessEnabled } from "@/lib/app-access";
import { getSpotifySession } from "@/lib/spotify-auth";

export default async function Home() {
  const { session } = await getSpotifySession();
  const isConnected = !!session;
  const appAccessEnabled = isSyncAppPublicAccessEnabled();

  return (
    <PublicSiteShell
      isConnected={isConnected}
      appAccessEnabled={appAccessEnabled}
    >
      <section className="public-hero">
        <div className="public-hero-copy">
          <p className="public-kicker">Public Site</p>
          <h1 className="public-title">
            {appAccessEnabled
              ? "Publish the product, not the streaming sync."
              : "The public site is live. The sync app is paused."}
          </h1>
          <p className="public-copy">
            {appAccessEnabled
              ? "This site is now public-facing, with the Spotify and YouTube synchronized playback experience isolated behind login at /app. Public pages can carry informational content and optional ads after visitor consent."
              : "This site is public-facing, but the synchronized Spotify and YouTube playback experience is disabled in production by default. Public pages remain available for documentation and marketing."}
          </p>
          <div className="public-actions">
            <Link
              className="btn-primary"
              href={
                appAccessEnabled
                  ? isConnected
                    ? "/app"
                    : "/api/auth/spotify/login"
                  : "/about"
              }
            >
              {appAccessEnabled
                ? isConnected
                  ? "Open Synced App"
                  : "Connect Spotify"
                : "Read Access Policy"}
            </Link>
            <Link className="btn-secondary" href={appAccessEnabled ? "/about" : "/terms"}>
              {appAccessEnabled ? "Learn How It Works" : "Review Terms"}
            </Link>
          </div>
          {!appAccessEnabled ? (
            <p className="public-copy public-copy-emphasis">
              Production access can be reopened only by setting
              <code> ENABLE_SYNC_APP_PUBLIC_ACCESS=true</code>.
            </p>
          ) : null}
        </div>
        <div className="public-hero-panel">
          <div className="marketing-card marketing-card-spotlight">
            <p className="marketing-eyebrow">Safer rollout</p>
            <h2>What changed</h2>
            <ul className="marketing-list">
              <li>Public homepage, about page, privacy policy, and terms.</li>
              <li>Synced player moved to <code>/app</code> and still requires Spotify auth.</li>
              <li>Ads are reserved for public pages only and gated by visitor consent.</li>
              <li>Production access to <code>/app</code> is now disabled by default.</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="marketing-grid">
        <article className="marketing-card">
          <p className="marketing-eyebrow">Audience</p>
          <h2>Open to the public</h2>
          <p>
            Visitors can now browse the site without being forced into Spotify login on
            first load. The authenticated media workflow is available separately only
            when you explicitly enable it.
          </p>
        </article>
        <article className="marketing-card">
          <p className="marketing-eyebrow">Monetization</p>
          <h2>Ads stay off the player</h2>
          <p>
            The synchronized playback screen remains ad-free. Public informational pages
            can render ad inventory only after the user opts in.
          </p>
        </article>
        <article className="marketing-card">
          <p className="marketing-eyebrow">Operations</p>
          <h2>Public docs are in place</h2>
          <p>
            The site now has linked privacy and terms pages so you have a baseline policy
            surface before exposing traffic to the public web.
          </p>
        </article>
      </section>

      <section className="marketing-section">
        <div className="marketing-copy">
          <p className="marketing-eyebrow">Ad-ready placement</p>
          <h2>Consent-gated sponsor slot</h2>
          <p>
            This area is designed for AdSense or another compliant display network on
            public pages only. Nothing is injected until the visitor grants consent.
          </p>
        </div>
        <PublicAdSlot
          slot="homepage-leaderboard"
          title="Homepage sponsor placement"
          description="Displayed only on public pages and only after ad consent is granted."
        />
      </section>
    </PublicSiteShell>
  );
}
