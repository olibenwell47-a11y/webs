import PublicSiteShell from "@/components/public-site-shell";
import { isSyncAppPublicAccessEnabled } from "@/lib/app-access";
import { getSpotifySession } from "@/lib/spotify-auth";

export default async function PrivacyPage() {
  const { session } = await getSpotifySession();
  const appAccessEnabled = isSyncAppPublicAccessEnabled();

  return (
    <PublicSiteShell isConnected={!!session} appAccessEnabled={appAccessEnabled}>
      <section className="legal-hero">
        <p className="public-kicker">Privacy</p>
        <h1 className="legal-title">Privacy Policy</h1>
        <p className="legal-intro">
          This page describes the main categories of data the site handles. Review and
          customize it before using the site commercially or sending production traffic.
        </p>
      </section>

      <section className="legal-page">
        <h2>Information we collect</h2>
        <p>
          If you connect Spotify, the site stores a signed session cookie containing
          Spotify access and refresh tokens so it can read playback status and perform
          allowed control actions on your behalf.
        </p>

        <h2>Public-page advertising</h2>
        <p>
          Public pages may display advertising only after you explicitly grant consent.
          If you decline, the site keeps ad inventory disabled and shows non-personalized
          placeholder content instead.
        </p>

        <h2>Third-party services</h2>
        <p>
          The site may communicate with Spotify, YouTube, MusicBrainz, TheAudioDB, and
          optional advertising providers. Each provider processes requests under its own
          terms and privacy practices.
        </p>

        <h2>Cookies and local storage</h2>
        <p>
          The site uses cookies for authenticated Spotify sessions and local storage for
          preferences such as visual theme and ad-consent state.
        </p>

        <h2>Your choices</h2>
        <p>
          You can disconnect Spotify, clear browser storage, and revisit consent choices
          at any time by using your browser controls or the consent prompt when shown.
        </p>

        <h2>Important note</h2>
        <p>
          This policy is a technical baseline, not legal advice. You should review it
          with counsel before public monetization or regulated-region rollout.
        </p>
      </section>
    </PublicSiteShell>
  );
}
