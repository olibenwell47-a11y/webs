import {
  compositeSimilarity,
  normalizeArtistName,
  normalizeTrackTitle,
} from "./video-normalize";
import { upsertKnownYouTubeVideoRecord } from "./youtube-video-catalog";

type SearchResult = {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
    description?: string;
  };
};

type SearchResponse = {
  items?: SearchResult[];
};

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

type Candidate = {
  videoId: string;
  title: string;
  channelTitle: string;
  score: number;
};

const NEGATIVE_SIGNALS = [
  "lyrics",
  "lyric video",
  "audio",
  "live",
  "cover",
  "reaction",
  "sped up",
  "slowed",
  "remix",
  "fan made",
  "nightcore",
];

export type ScoredSearchMatch = {
  videoId: string;
  title: string;
  channelTitle: string;
  tags?: string[];
  score: number;
};

function hasAnySignal(text: string, signals: string[]): boolean {
  const lower = text.toLowerCase();
  return signals.some((signal) => lower.includes(signal));
}

function classifyGoogleApiError(body: string): string {
  const lower = body.toLowerCase();
  if (lower.includes("quota")) {
    return "YouTube search quota exceeded.";
  }
  if (
    lower.includes("api key not valid") ||
    lower.includes("api_key_invalid")
  ) {
    return "YouTube API key is invalid.";
  }
  if (
    lower.includes("unregistered callers") ||
    lower.includes("permission_denied") ||
    lower.includes("forbidden")
  ) {
    return "YouTube API request is blocked by Google project or key restrictions.";
  }
  return "YouTube search request failed.";
}

function scoreCandidate(params: {
  candidate: SearchResult;
  artist: string;
  track: string;
  allowLive: boolean;
}): Candidate | null {
  const videoId = params.candidate.id?.videoId;
  if (!videoId) {
    return null;
  }

  const title = params.candidate.snippet?.title ?? "";
  const channelTitle = params.candidate.snippet?.channelTitle ?? "";
  const combined = `${title} ${channelTitle}`.toLowerCase();

  const normalizedNeedle = `${normalizeArtistName(params.artist)} ${normalizeTrackTitle(
    params.track,
  )}`;
  const normalizedHaystack = `${normalizeArtistName(channelTitle)} ${normalizeTrackTitle(
    title,
  )}`;
  let score = compositeSimilarity(normalizedNeedle, normalizedHaystack) * 70;

  if (combined.includes("official music video") || combined.includes("official video")) {
    score += 26;
  } else if (combined.includes("official")) {
    score += 10;
  }

  if (combined.includes("vevo")) {
    score += 18;
  }

  if (normalizeArtistName(channelTitle).includes(normalizeArtistName(params.artist))) {
    score += 10;
  }

  if (hasAnySignal(combined, NEGATIVE_SIGNALS)) {
    score -= 28;
  }

  if (!params.allowLive && combined.includes("live")) {
    score -= 18;
  }

  if (channelTitle.toLowerCase().endsWith(" - topic")) {
    score -= 22;
  }

  return {
    videoId,
    title: title || "YouTube video",
    channelTitle: channelTitle || "Unknown channel",
    score,
  };
}

async function listEmbeddableIds(
  apiKey: string,
  ids: string[],
): Promise<Map<string, { title: string; channelTitle: string; tags: string[] }>> {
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
    {
      cache: "no-store",
    },
  );
  if (!response.ok) {
    return new Map();
  }

  const json = (await response.json()) as VideosListResponse;
  const idsSet = new Map<string, { title: string; channelTitle: string; tags: string[] }>();
  for (const item of json.items ?? []) {
    const id = item.id;
    if (!id) continue;
    if (item.status?.embeddable === false) continue;
    if (item.status?.privacyStatus && item.status.privacyStatus !== "public") {
      continue;
    }
    const title = item.snippet?.title?.trim() || "YouTube video";
    const channelTitle = item.snippet?.channelTitle?.trim() || "Unknown channel";
    const tags = Array.isArray(item.snippet?.tags)
      ? item.snippet?.tags.filter((tag): tag is string => typeof tag === "string")
      : [];
    idsSet.set(id, { title, channelTitle, tags });
    await upsertKnownYouTubeVideoRecord({
      videoId: id,
      title,
      channelTitle,
      tags,
      privacyStatus: item.status?.privacyStatus ?? null,
      embeddable: true,
    });
  }

  return idsSet;
}

function buildQueries(params: {
  artist: string;
  track: string;
  album?: string;
  allowLive: boolean;
}): string[] {
  const strict = `${params.artist} ${params.track} official music video`;
  const loose = `${params.artist} ${params.track}`;
  const albumAware = params.album
    ? `${params.artist} ${params.track} ${params.album}`
    : "";

  const negativeTerms = params.allowLive
    ? "-lyrics -lyric -visualizer -nightcore -reaction -fanmade"
    : "-lyrics -lyric -visualizer -live -cover -reaction -nightcore -sped up -slowed -fanmade";

  return [`${strict} ${negativeTerms}`.trim(), `${loose} ${negativeTerms}`.trim(), `${albumAware} ${negativeTerms}`.trim()].filter(Boolean);
}

async function searchCandidates(params: {
  apiKey: string;
  query: string;
  artist: string;
  track: string;
  allowLive: boolean;
}): Promise<Candidate[]> {
  const search = new URLSearchParams({
    key: params.apiKey,
    part: "snippet",
    type: "video",
    maxResults: "8",
    videoEmbeddable: "true",
    safeSearch: "none",
    q: params.query,
  });

  const response = await fetch(
    `https://www.googleapis.com/youtube/v3/search?${search.toString()}`,
    { cache: "no-store" },
  );
  if (!response.ok) {
    const body = await response.text();
    throw new Error(classifyGoogleApiError(body));
  }

  const json = (await response.json()) as SearchResponse;
  const scored = (json.items ?? [])
    .map((item) =>
      scoreCandidate({
        candidate: item,
        artist: params.artist,
        track: params.track,
        allowLive: params.allowLive,
      }),
    )
    .filter((item): item is Candidate => !!item)
    .sort((a, b) => b.score - a.score);

  return scored;
}

export async function findBestYouTubeFallbackMatch(params: {
  apiKey: string;
  artist: string;
  track: string;
  album?: string;
  allowLive: boolean;
  minScore?: number;
}): Promise<ScoredSearchMatch | null> {
  const minScore = params.minScore ?? 42;
  const queries = buildQueries(params);

  const byId = new Map<string, Candidate>();
  for (const query of queries) {
    const candidates = await searchCandidates({
      apiKey: params.apiKey,
      query,
      artist: params.artist,
      track: params.track,
      allowLive: params.allowLive,
    });

    for (const candidate of candidates) {
      const existing = byId.get(candidate.videoId);
      if (!existing || candidate.score > existing.score) {
        byId.set(candidate.videoId, candidate);
      }
    }

    const currentBest = [...byId.values()].sort((a, b) => b.score - a.score)[0];
    if (currentBest && currentBest.score >= minScore + 6) {
      break;
    }
  }

  const ranked = [...byId.values()].sort((a, b) => b.score - a.score);
  if (ranked.length === 0) {
    return null;
  }

  const embeddable = await listEmbeddableIds(
    params.apiKey,
    ranked.map((item) => item.videoId),
  );

  const best = ranked.find((item) => embeddable.has(item.videoId) && item.score >= minScore);
  if (!best) {
    return null;
  }
  const metadata = embeddable.get(best.videoId);

  return {
    videoId: best.videoId,
    title: metadata?.title ?? best.title,
    channelTitle: metadata?.channelTitle ?? best.channelTitle,
    tags: metadata?.tags ?? [],
    score: best.score,
  };
}
