import { NextResponse } from "next/server";

import { findYouTubeVideo } from "@/lib/youtube-lookup";

type PrefetchTrack = {
  key: string;
  track: string;
  artist?: string;
  album?: string;
};

type PrefetchRequest = {
  tracks?: PrefetchTrack[];
  allowLive?: boolean;
};

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const tracks = (body as PrefetchRequest)?.tracks ?? [];
  const allowLive = Boolean((body as PrefetchRequest)?.allowLive);
  if (!Array.isArray(tracks) || tracks.length === 0) {
    return NextResponse.json({ results: [] });
  }

  const trimmed = tracks.slice(0, 6);
  const results = await Promise.all(
    trimmed.map(async (item) => {
      if (!item?.key || !item?.track) {
        return {
          key: item?.key ?? "",
          videoId: null,
          title: null,
          channelTitle: null,
          reason: "Invalid prefetch payload item.",
        };
      }

      try {
        const result = await findYouTubeVideo({
          track: item.track,
          artist: item.artist ?? "",
          album: item.album ?? "",
          allowLive,
        });
        return {
          key: item.key,
          videoId: result.videoId,
          title: result.title,
          channelTitle: result.channelTitle,
          reason: result.reason,
          source: result.source,
        };
      } catch (error) {
        return {
          key: item.key,
          videoId: null,
          title: null,
          channelTitle: null,
          reason:
            error instanceof Error ? error.message : "YouTube prefetch failed.",
          source: "no-match",
        };
      }
    }),
  );

  const quotaLimited = results.some((item) =>
    (item.reason ?? "").toLowerCase().includes("quota"),
  );

  return NextResponse.json({ results, quotaLimited });
}
