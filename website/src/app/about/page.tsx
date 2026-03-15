import PublicAdSlot from "@/components/public-ad-slot";
import PublicSiteShell from "@/components/public-site-shell";
import { isSyncAppPublicAccessEnabled } from "@/lib/app-access";
import { getSpotifySession } from "@/lib/spotify-auth";

export default async function AboutPage() {
  const { session } = await getSpotifySession();
  const appAccessEnabled = isSyncAppPublicAccessEnabled();

  return (
    <PublicSiteShell isConnected={!!session} appAccessEnabled={appAccessEnabled}>
      <section className="legal-hero">
        <p className="public-kicker">About</p>
        <h1 className="legal-title">How this site is structured now</h1>
        <p className="legal-intro">
          The public site is a marketing and documentation surface. The synchronized
          Spotify and YouTube playback tool remains a separate authenticated experience
          behind <code>/app</code>.
        </p>
      </section>

      <section className="legal-grid">
        <article className="legal-card">
          <h2>Public pages</h2>
          <p>
            Public visitors can read informational content, review policies, and see
            optional sponsor inventory after consent.
          </p>
        </article>
        <article className="legal-card">
          <h2>Authenticated app</h2>
          <p>
            Playback sync, queue inspection, Spotify control calls, and developer tools
            remain restricted to connected users with a valid Spotify session, and the
            route stays disabled in production until you explicitly enable it.
          </p>
        </article>
        <article className="legal-card">
          <h2>Ad boundaries</h2>
          <p>
            Ads are intentionally not rendered inside the synchronized media experience.
            The implementation keeps monetization UI on the public side of the product.
          </p>
        </article>
      </section>

      <PublicAdSlot
        slot="about-inline"
        title="About page sponsor placement"
        description="This slot is available for compliant public-page advertising after consent."
      />
    </PublicSiteShell>
  );
}
