import { NextResponse } from "next/server";

import {
  clearSpotifySession,
  getSpotifySession,
  setSpotifySession,
  type SpotifySession,
} from "@/lib/spotify-auth";
import { needsRefresh, refreshSession } from "@/lib/spotify-api";

export async function requireSpotifySession(): Promise<
  | { ok: true; session: SpotifySession }
  | { ok: false; response: NextResponse }
> {
  const { session } = await getSpotifySession();
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Spotify account not connected." },
        { status: 401 },
      ),
    };
  }

  if (!needsRefresh(session)) {
    return { ok: true, session };
  }

  try {
    const refreshed = await refreshSession(session);
    await setSpotifySession(refreshed);
    return { ok: true, session: refreshed };
  } catch {
    await clearSpotifySession();
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Spotify session expired. Please connect again." },
        { status: 401 },
      ),
    };
  }
}

