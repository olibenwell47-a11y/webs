import PublicSiteShell from "@/components/public-site-shell";
import { isSyncAppPublicAccessEnabled } from "@/lib/app-access";
import { getSpotifySession } from "@/lib/spotify-auth";

export default async function TermsPage() {
  const { session } = await getSpotifySession();
  const appAccessEnabled = isSyncAppPublicAccessEnabled();

  return (
    <PublicSiteShell isConnected={!!session} appAccessEnabled={appAccessEnabled}>
      <section className="legal-hero">
        <p className="public-kicker">Terms</p>
        <h1 className="legal-title">Terms of Use</h1>
        <p className="legal-intro">
          These terms describe baseline usage rules for the public site and the separate
          authenticated sync tool. Review and adapt them before production launch.
        </p>
      </section>

      <section className="legal-page">
        <h2>Public website</h2>
        <p>
          The public website provides informational content about the product and may
          include consent-gated advertising on certain pages.
        </p>

        <h2>Authenticated features</h2>
        <p>
          The synchronized playback features require a connected Spotify account and are
          provided separately at <code>/app</code>. In production, the route is disabled
          by default unless you explicitly enable it. Access may be limited, suspended,
          or removed if third-party platform requirements change.
        </p>

        <h2>Third-party terms</h2>
        <p>
          Use of Spotify, YouTube, and any advertising provider remains subject to each
          provider&apos;s terms, developer policies, and technical restrictions. You are
          responsible for complying with those external requirements.
        </p>

        <h2>No warranty</h2>
        <p>
          The site is provided as-is. Playback sync, metadata lookups, and public content
          availability may change without notice.
        </p>

        <h2>Commercial use review</h2>
        <p>
          Before monetizing or promoting the authenticated sync experience, obtain your
          own legal review of platform-policy and advertising compliance.
        </p>
      </section>
    </PublicSiteShell>
  );
}
