import crypto from "node:crypto";
import { NextResponse } from "next/server";

import { getBaseUrl } from "@/lib/app-url";
import { setOAuthState } from "@/lib/spotify-auth";
import { buildSpotifyAuthUrl } from "@/lib/spotify-api";

export async function GET(request: Request) {
  try {
    const state = crypto.randomBytes(24).toString("hex");
    const redirectUri = `${getBaseUrl(request)}/api/auth/spotify/callback`;
    await setOAuthState(state);

    return NextResponse.redirect(
      buildSpotifyAuthUrl({
        state,
        redirectUri,
      }),
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to start Spotify login.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

