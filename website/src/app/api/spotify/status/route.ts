import { NextResponse } from "next/server";

import {
  mapPlaybackItem,
  spotifyApiRequest,
} from "@/lib/spotify-api";
import { clearSpotifySession } from "@/lib/spotify-auth";
import { requireSpotifySession } from "@/lib/spotify-session-server";

type QueueResponse = {
  currently_playing: unknown;
  queue?: unknown[];
};

type PlaybackResponse = {
  is_playing?: boolean;
  device?: { is_active?: boolean; name?: string; id?: string | null };
  progress_ms?: number;
};

function errorResponse(status: number, message: string) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET() {
  const auth = await requireSpotifySession();
  if (!auth.ok) {
    return auth.response;
  }

  const queueResult = await spotifyApiRequest("/me/player/queue", auth.session.accessToken);
  if (queueResult.status === 401) {
    await clearSpotifySession();
    return errorResponse(401, "Spotify authorization expired. Please reconnect.");
  }

  if (queueResult.status === 403) {
    return errorResponse(
      403,
      "Spotify Premium with active playback is required for queue access.",
    );
  }

  if (queueResult.status === 204) {
    return NextResponse.json({
      connected: true,
      hasActiveDevice: false,
      isPlaying: false,
      deviceName: null,
      deviceId: null,
      currentlyPlaying: null,
      queue: [],
    });
  }

  if (!queueResult.ok) {
    const details = await queueResult.text();
    return errorResponse(
      queueResult.status,
      details || "Unable to fetch Spotify queue.",
    );
  }

  const queueData = (await queueResult.json()) as QueueResponse;

  const playbackResult = await spotifyApiRequest("/me/player", auth.session.accessToken);
  let hasActiveDevice = false;
  let isPlaying = false;
  let deviceName: string | null = null;
  let deviceId: string | null = null;
  let progressMs = 0;

  if (playbackResult.status === 204) {
    hasActiveDevice = false;
    isPlaying = false;
  } else if (playbackResult.ok) {
    const playbackData = (await playbackResult.json()) as PlaybackResponse;
    hasActiveDevice = !!playbackData.device?.is_active;
    isPlaying = !!playbackData.is_playing;
    deviceName = playbackData.device?.name ?? null;
    deviceId = playbackData.device?.id ?? null;
    progressMs = playbackData.progress_ms ?? 0;
  }

  const queue = (queueData.queue ?? [])
    .map((item) => mapPlaybackItem(item))
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return NextResponse.json({
    connected: true,
    hasActiveDevice,
    isPlaying,
    deviceName,
    deviceId,
    progressMs,
    currentlyPlaying: mapPlaybackItem(queueData.currently_playing),
    queue,
  });
}
