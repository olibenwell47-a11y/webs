import { NextResponse } from "next/server";

import { spotifyApiRequest } from "@/lib/spotify-api";
import { clearSpotifySession } from "@/lib/spotify-auth";
import { requireSpotifySession } from "@/lib/spotify-session-server";

export async function runControlCommand(
  method: "PUT" | "POST",
  path: "/me/player/pause" | "/me/player/play" | "/me/player/next",
) {
  const auth = await requireSpotifySession();
  if (!auth.ok) {
    return auth.response;
  }

  const response = await spotifyApiRequest(path, auth.session.accessToken, {
    method,
  });

  if (response.status === 401) {
    await clearSpotifySession();
    return NextResponse.json(
      { error: "Spotify authorization expired. Please reconnect." },
      { status: 401 },
    );
  }

  if (response.status === 404) {
    return NextResponse.json(
      { error: "No active Spotify playback device found." },
      { status: 404 },
    );
  }

  if (!response.ok) {
    const details = await response.text();
    return NextResponse.json(
      { error: details || "Spotify command failed." },
      { status: response.status },
    );
  }

  return NextResponse.json({ ok: true });
}

