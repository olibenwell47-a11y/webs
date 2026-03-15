import { redirect } from "next/navigation";

import AppErrorBoundary from "@/components/app-error-boundary";
import PublicSiteShell from "@/components/public-site-shell";
import { isSyncAppPublicAccessEnabled } from "@/lib/app-access";
import SpotifyVideoSync from "@/components/spotify-video-sync";
import { getSpotifySession } from "@/lib/spotify-auth";

export default async function AppPage() {
  if (!isSyncAppPublicAccessEnabled()) {
    return (
      <PublicSiteShell isConnected={false} appAccessEnabled={false}>
        <section className="legal-hero">
          <p className="public-kicker">App Access</p>
          <h1 className="legal-title">The synchronized app is paused in production.</h1>
          <p className="legal-intro">
            Public access to <code>/app</code> is disabled by default. This keeps the
            marketing site live while requiring an explicit deployment decision before
            reopening the synchronized playback tool.
          </p>
        </section>

        <section className="legal-page">
          <h2>Default behavior</h2>
          <p>
            In production, the route remains closed unless the deployment sets
            <code> ENABLE_SYNC_APP_PUBLIC_ACCESS=true</code>.
          </p>

          <h2>Why this exists</h2>
          <p>
            The public site can stay available for documentation and marketing while the
            higher-risk synchronized playback experience remains off by default.
          </p>
        </section>
      </PublicSiteShell>
    );
  }

  const { session } = await getSpotifySession();
  if (!session) {
    redirect("/api/auth/spotify/login");
  }

  return (
    <AppErrorBoundary>
      <SpotifyVideoSync />
    </AppErrorBoundary>
  );
}
