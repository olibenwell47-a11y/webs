import { NextResponse } from "next/server";

import { findTimedLyrics } from "@/lib/lyrics-lookup";
import { requireSpotifySession } from "@/lib/spotify-session-server";

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

export async function GET(request: Request) {
  const track = new URL(request.url).searchParams.get("track")?.trim();
  const artist = new URL(request.url).searchParams.get("artist")?.trim();
  const album = new URL(request.url).searchParams.get("album")?.trim() ?? "";
  const durationMsRaw =
    new URL(request.url).searchParams.get("durationMs")?.trim() ?? "";
  const artistIdsRaw =
    new URL(request.url).searchParams.get("artistIds")?.trim() ?? "";

  if (!track || !artist) {
    return badRequest("Missing track or artist query parameter.");
  }

  const auth = await requireSpotifySession();
  if (!auth.ok) {
    return auth.response;
  }

  const durationMs = Number(durationMsRaw);
  const artistIds = artistIdsRaw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  try {
    const lyrics = await findTimedLyrics({
      track,
      artist,
      album,
      durationMs: Number.isFinite(durationMs) ? durationMs : null,
      artistIds,
      accessToken: auth.session.accessToken,
    });

    if (!lyrics) {
      return NextResponse.json(
        { error: "No synced lyrics were found for this track." },
        { status: 404 },
      );
    }

    return NextResponse.json(lyrics);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Lyrics lookup failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
