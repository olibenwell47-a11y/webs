import { NextResponse } from "next/server";

import { getBaseUrl } from "@/lib/app-url";
import {
  consumeOAuthState,
  setSpotifySession,
} from "@/lib/spotify-auth";
import { exchangeCodeForSession } from "@/lib/spotify-api";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");

  const baseUrl = getBaseUrl(request);
  if (error) {
    return NextResponse.redirect(`${baseUrl}/?error=${encodeURIComponent(error)}`);
  }

  if (!code || !state) {
    return NextResponse.redirect(
      `${baseUrl}/?error=${encodeURIComponent("missing_code_or_state")}`,
    );
  }

  const validState = await consumeOAuthState(state);
  if (!validState) {
    return NextResponse.redirect(
      `${baseUrl}/?error=${encodeURIComponent("invalid_state")}`,
    );
  }

  try {
    const redirectUri = `${baseUrl}/api/auth/spotify/callback`;
    const session = await exchangeCodeForSession({
      code,
      redirectUri,
    });

    await setSpotifySession(session);
    return NextResponse.redirect(`${baseUrl}/?connected=1`);
  } catch (caught) {
    const message =
      caught instanceof Error ? caught.message : "spotify_auth_failed";
    return NextResponse.redirect(
      `${baseUrl}/?error=${encodeURIComponent(message)}`,
    );
  }
}

