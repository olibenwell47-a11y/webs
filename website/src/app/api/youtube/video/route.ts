import { NextResponse } from "next/server";
import { findYouTubeVideo } from "@/lib/youtube-lookup";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const track = url.searchParams.get("track")?.trim();
  const artist = url.searchParams.get("artist")?.trim();
  const album = url.searchParams.get("album")?.trim();
  const allowLiveParam = url.searchParams.get("allowLive")?.trim().toLowerCase();
  const allowLive = allowLiveParam === "1" || allowLiveParam === "true";

  if (!track) {
    return NextResponse.json(
      { error: "Missing track query parameter." },
      { status: 400 },
    );
  }

  try {
    const result = await findYouTubeVideo({
      track,
      artist: artist ?? "",
      album: album ?? "",
      allowLive,
    });

    if (!result.videoId) {
      const reason = (result.reason ?? "").toLowerCase();
      const quotaLimited = reason.includes("quota");
      const configIssue =
        reason.includes("missing youtube_api_key") ||
        reason.includes("api key is invalid") ||
        reason.includes("key restrictions") ||
        reason.includes("google project");
      return NextResponse.json(
        { error: result.reason ?? "No embeddable video found." },
        { status: quotaLimited ? 429 : configIssue ? 500 : 404 },
      );
    }

    return NextResponse.json({
      videoId: result.videoId,
      title: result.title ?? "YouTube video",
      channelTitle: result.channelTitle,
      query: result.query,
      reason: result.reason,
      source: result.source,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "YouTube lookup failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
