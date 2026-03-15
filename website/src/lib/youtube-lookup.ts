import {
  deleteVideoMatchRecord,
  getVideoMatchRecord,
  shouldRevalidateVideoId,
  upsertVideoMatchRecord,
  type VideoMatchSource,
} from "./video-match-cache";
import { findVideoFromLocalDataset } from "./video-dataset";
import { findVideoFromMetadataSources } from "./video-metadata-sources";
import { findBestYouTubeFallbackMatch } from "./youtube-search-fallback";
import { isYouTubeSearchFallbackEnabled } from "./youtube-settings";
import {
  findBestKnownYouTubeVideoMatch,
  getKnownYouTubeVideoRecord,
  upsertKnownYouTubeVideoRecord,
} from "./youtube-video-catalog";

type VideosListResponse = {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
      tags?: string[];
    };
    status?: {
      embeddable?: boolean;
      privacyStatus?: string;
    };
  }>;
};

type VerifiedVideoMetadata = {
  title: string | null;
  channelTitle: string | null;
  tags: string[];
};

export type YouTubeLookupResult = {
  videoId: string | null;
  title: string | null;
  channelTitle: string | null;
  query: string;
  reason: string | null;
  source:
    | "cache"
    | "local-dataset"
    | "audiodb"
    | "musicbrainz"
    | "known-video-catalog"
    | "youtube-search"
    | "no-match"
    | "quota-fallback";
};

const QUOTA_COOLDOWN_MS = 1000 * 60 * 30;
let quotaBlockedUntil = 0;

function isQuotaExceededMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("quotaexceeded") ||
    lower.includes("exceeded your quota") ||
    lower.includes("quota")
  );
}

function isQuotaReason(reason: string | null | undefined): boolean {
  return !!reason && isQuotaExceededMessage(reason);
}

function isConfigReason(reason: string | null | undefined): boolean {
  if (!reason) {
    return false;
  }
  const lower = reason.toLowerCase();
  return (
    lower.includes("missing youtube_api_key") ||
    lower.includes("api key is invalid") ||
    lower.includes("key restrictions") ||
    lower.includes("google project")
  );
}

function makeQuery(params: {
  track: string;
  artist: string;
  album?: string;
  allowLive: boolean;
}): string {
  const liveExclusions = params.allowLive
    ? ""
    : " -live -concert -session -acoustic";
  const albumPart = params.album ? ` ${params.album}` : "";
  return `${params.artist} ${params.track}${albumPart} official music video${liveExclusions} -audio -lyrics -lyric -visualizer`.trim();
}

function getApiKey(): string | null {
  const value = process.env.YOUTUBE_API_KEY?.trim();
  if (!value) {
    return null;
  }

  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    const unquoted = value.slice(1, -1).trim();
    return unquoted || null;
  }

  return value;
}

function quotaFallbackResult(query: string): YouTubeLookupResult {
  return {
    videoId: null,
    title: null,
    channelTitle: null,
    query,
    reason:
      "YouTube API quota is temporarily exhausted. Using AI cover loop fallback until quota resets.",
    source: "quota-fallback",
  };
}

function noMatchResult(query: string, reason: string): YouTubeLookupResult {
  return {
    videoId: null,
    title: null,
    channelTitle: null,
    query,
    reason,
    source: "no-match",
  };
}

async function fetchVerifiedVideos(
  apiKey: string,
  ids: string[],
): Promise<Map<string, VerifiedVideoMetadata>> {
  if (ids.length === 0) {
    return new Map();
  }

  const search = new URLSearchParams({
    key: apiKey,
    part: "snippet,status",
    id: ids.join(","),
    maxResults: String(Math.min(ids.length, 50)),
  });

  const response = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?${search.toString()}`,
    { cache: "no-store" },
  );

  if (!response.ok) {
    const body = await response.text();
    if (isQuotaExceededMessage(body)) {
      quotaBlockedUntil = Date.now() + QUOTA_COOLDOWN_MS;
      return new Map();
    }

    return new Map(
      ids.map((id) => [
        id,
        {
          title: "YouTube video",
          channelTitle: null,
          tags: [],
        },
      ]),
    );
  }

  const json = (await response.json()) as VideosListResponse;
  const valid = new Map<string, VerifiedVideoMetadata>();
  for (const item of json.items ?? []) {
    const id = item.id;
    if (!id) continue;
    if (item.status?.embeddable === false) continue;
    if (item.status?.privacyStatus && item.status.privacyStatus !== "public") {
      continue;
    }

    const title = item.snippet?.title?.trim() || "YouTube video";
    const channelTitle = item.snippet?.channelTitle?.trim() || null;
    const tags = Array.isArray(item.snippet?.tags)
      ? item.snippet?.tags.filter((tag): tag is string => typeof tag === "string")
      : [];

    valid.set(id, {
      title,
      channelTitle,
      tags,
    });

    await upsertKnownYouTubeVideoRecord({
      videoId: id,
      title,
      channelTitle,
      tags,
      privacyStatus: item.status?.privacyStatus ?? null,
      embeddable: true,
    });
  }

  return valid;
}

function toResultFromCache(params: {
  query: string;
  videoId: string;
  title: string | null;
  channelTitle: string | null;
}): YouTubeLookupResult {
  return {
    videoId: params.videoId,
    title: params.title ?? "YouTube video",
    channelTitle: params.channelTitle,
    query: params.query,
    reason: null,
    source: "cache",
  };
}

function toResultFromMetadata(params: {
  query: string;
  videoId: string;
  title: string | null;
  channelTitle: string | null;
  source: VideoMatchSource;
}): YouTubeLookupResult {
  const sourceMap: Record<VideoMatchSource, YouTubeLookupResult["source"]> = {
    "local-dataset": "local-dataset",
    audiodb: "audiodb",
    musicbrainz: "musicbrainz",
    "known-video-catalog": "known-video-catalog",
    "youtube-search": "youtube-search",
    "quota-fallback": "quota-fallback",
    "no-match": "no-match",
  };

  return {
    videoId: params.videoId,
    title: params.title ?? "YouTube video",
    channelTitle: params.channelTitle,
    query: params.query,
    reason: null,
    source: sourceMap[params.source] ?? "youtube-search",
  };
}

async function verifyVideoIfNeeded(params: {
  apiKey: string | null;
  videoId: string;
  shouldVerify: boolean;
}): Promise<{
  valid: boolean;
  title: string | null;
  channelTitle: string | null;
  tags: string[];
}> {
  const known = await getKnownYouTubeVideoRecord(params.videoId);
  if (!params.shouldVerify || !params.apiKey) {
    return {
      valid: true,
      title: known?.title ?? null,
      channelTitle: known?.channelTitle ?? null,
      tags: known?.tags ?? [],
    };
  }

  const valid = await fetchVerifiedVideos(params.apiKey, [params.videoId]);
  const metadata = valid.get(params.videoId);
  return {
    valid: !!metadata,
    title: metadata?.title ?? known?.title ?? null,
    channelTitle: metadata?.channelTitle ?? known?.channelTitle ?? null,
    tags: metadata?.tags ?? known?.tags ?? [],
  };
}

export async function findYouTubeVideo(params: {
  track: string;
  artist?: string;
  album?: string;
  allowLive?: boolean;
}): Promise<YouTubeLookupResult> {
  const track = params.track.trim();
  const artist = (params.artist ?? "").trim();
  const album = (params.album ?? "").trim();
  const allowLive = params.allowLive ?? false;
  if (!track) {
    return noMatchResult("", "Missing track query parameter.");
  }

  const query = makeQuery({ track, artist, album, allowLive });
  const apiKey = getApiKey();

  if (!apiKey) {
    return noMatchResult(
      query,
      "Missing YOUTUBE_API_KEY. Add it in Vercel Project Settings to enable YouTube lookup.",
    );
  }

  const cached = await getVideoMatchRecord({ track, artist, allowLive });
  if (cached) {
    if (!cached.videoId) {
      if (
        cached.source === "quota-fallback" ||
        isQuotaReason(cached.reason) ||
        isConfigReason(cached.reason)
      ) {
        await deleteVideoMatchRecord({ track, artist, allowLive });
      } else {
        return noMatchResult(
          query,
          cached.reason ??
            "Cached no-match result. Showing AI cover loop fallback for now.",
        );
      }
    }
    if (cached.videoId) {
      const cacheVideo = await verifyVideoIfNeeded({
        apiKey,
        videoId: cached.videoId,
        shouldVerify: shouldRevalidateVideoId(cached),
      });
      if (cacheVideo.valid) {
        await upsertVideoMatchRecord({
          track,
          artist,
          allowLive,
          videoId: cached.videoId,
          title: cacheVideo.title ?? cached.title,
          channelTitle: cacheVideo.channelTitle ?? cached.channelTitle,
          tags: cacheVideo.tags.length > 0 ? cacheVideo.tags : cached.tags,
          source: cached.source,
          reason: null,
          verifiedAt: Date.now(),
        });
        return toResultFromCache({
          query,
          videoId: cached.videoId,
          title: cacheVideo.title ?? cached.title,
          channelTitle: cacheVideo.channelTitle ?? cached.channelTitle,
        });
      }

      await deleteVideoMatchRecord({ track, artist, allowLive });
    }
  }

  const datasetHit = await findVideoFromLocalDataset({
    track,
    artist,
    allowLive,
  });
  if (datasetHit?.videoId) {
    const datasetVideo = await verifyVideoIfNeeded({
      apiKey,
      videoId: datasetHit.videoId,
      shouldVerify: true,
    });

    if (datasetVideo.valid) {
      await upsertVideoMatchRecord({
        track,
        artist,
        allowLive,
        videoId: datasetHit.videoId,
        title: datasetVideo.title ?? datasetHit.title ?? `${artist} - ${track}`,
        channelTitle: datasetVideo.channelTitle,
        tags: datasetVideo.tags,
        source: "local-dataset",
        reason: null,
        verifiedAt: Date.now(),
      });
      return toResultFromMetadata({
        query,
        videoId: datasetHit.videoId,
        title: datasetVideo.title ?? datasetHit.title,
        channelTitle: datasetVideo.channelTitle,
        source: "local-dataset",
      });
    }
  }

  const metadataHit = await findVideoFromMetadataSources({
    track,
    artist,
    allowLive,
  });

  if (metadataHit?.videoId) {
    const metadataVideo = await verifyVideoIfNeeded({
      apiKey,
      videoId: metadataHit.videoId,
      shouldVerify: true,
    });

    if (metadataVideo.valid) {
      await upsertVideoMatchRecord({
        track,
        artist,
        allowLive,
        videoId: metadataHit.videoId,
        title: metadataVideo.title ?? metadataHit.title,
        channelTitle: metadataVideo.channelTitle ?? metadataHit.channelTitle,
        tags: metadataVideo.tags,
        source: metadataHit.source,
        reason: null,
        verifiedAt: Date.now(),
      });
      return toResultFromMetadata({
        query,
        videoId: metadataHit.videoId,
        title: metadataVideo.title ?? metadataHit.title,
        channelTitle: metadataVideo.channelTitle ?? metadataHit.channelTitle,
        source: metadataHit.source,
      });
    }
  }

  const knownVideoMatch = await findBestKnownYouTubeVideoMatch({
    artist,
    track,
    album,
    allowLive,
  });
  if (knownVideoMatch?.videoId) {
    await upsertVideoMatchRecord({
      track,
      artist,
      allowLive,
      videoId: knownVideoMatch.videoId,
      title: knownVideoMatch.title,
      channelTitle: knownVideoMatch.channelTitle,
      tags: knownVideoMatch.tags,
      source: "known-video-catalog",
      reason: null,
      verifiedAt: Date.now(),
    });
    return toResultFromMetadata({
      query,
      videoId: knownVideoMatch.videoId,
      title: knownVideoMatch.title,
      channelTitle: knownVideoMatch.channelTitle,
      source: "known-video-catalog",
    });
  }

  if (quotaBlockedUntil > Date.now()) {
    const result = quotaFallbackResult(query);
    await upsertVideoMatchRecord({
      track,
      artist,
      allowLive,
      videoId: null,
      title: null,
      channelTitle: null,
      tags: [],
      source: "quota-fallback",
      reason: result.reason,
      verifiedAt: null,
    });
    return result;
  }

  if (!isYouTubeSearchFallbackEnabled()) {
    const reason =
      "YouTube search fallback is disabled to conserve quota. Add a local dataset entry or resolve this track through an external metadata source.";
    await upsertVideoMatchRecord({
      track,
      artist,
      allowLive,
      videoId: null,
      title: null,
      channelTitle: null,
      tags: [],
      source: "no-match",
      reason,
      verifiedAt: null,
    });
    return noMatchResult(query, reason);
  }

  const minScore = Number(process.env.YOUTUBE_SEARCH_MIN_SCORE ?? "42");
  let fallback:
    | Awaited<ReturnType<typeof findBestYouTubeFallbackMatch>>
    | null = null;
  try {
    fallback = await findBestYouTubeFallbackMatch({
      apiKey,
      artist,
      track,
      album,
      allowLive,
      minScore: Number.isFinite(minScore) ? minScore : 42,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isQuotaExceededMessage(message)) {
      quotaBlockedUntil = Date.now() + QUOTA_COOLDOWN_MS;
      const result = quotaFallbackResult(query);
      await upsertVideoMatchRecord({
        track,
        artist,
        allowLive,
        videoId: null,
        title: null,
        channelTitle: null,
        tags: [],
        source: "quota-fallback",
        reason: result.reason,
        verifiedAt: null,
      });
      return result;
    }
    if (isConfigReason(message)) {
      return noMatchResult(query, message);
    }
    throw error;
  }
  if (!fallback?.videoId) {
    const reason = allowLive
      ? "No non-static embeddable music video found for this track. Falling back to AI cover loop."
      : "No non-static embeddable non-live music video found for this track. Falling back to AI cover loop.";

    await upsertVideoMatchRecord({
      track,
      artist,
      allowLive,
      videoId: null,
      title: null,
      channelTitle: null,
      tags: [],
      source: "no-match",
      reason,
      verifiedAt: null,
    });
    return noMatchResult(query, reason);
  }

  await upsertVideoMatchRecord({
    track,
    artist,
    allowLive,
    videoId: fallback.videoId,
    title: fallback.title ?? "YouTube video",
    channelTitle: fallback.channelTitle ?? null,
    tags: fallback.tags ?? [],
    source: "youtube-search",
    reason: null,
    verifiedAt: Date.now(),
  });

  return {
    videoId: fallback.videoId,
    title: fallback.title ?? "YouTube video",
    channelTitle: fallback.channelTitle ?? null,
    query,
    reason: null,
    source: "youtube-search",
  };
}
