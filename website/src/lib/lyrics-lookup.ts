import {
  compositeSimilarity,
  normalizeArtistName,
  normalizeTrackTitle,
} from "@/lib/video-normalize";
import { spotifyApiRequest } from "@/lib/spotify-api";

export type LyricsVisualStyle =
  | "default"
  | "metal"
  | "indie"
  | "pulse"
  | "neon";

export type TimedLyricLine = {
  startMs: number;
  text: string;
};

export type TimedLyricsResult = {
  artist: string;
  track: string;
  provider: "lrclib";
  style: LyricsVisualStyle;
  genres: string[];
  lines: TimedLyricLine[];
  synced: boolean;
};

type CacheEntry = {
  expiresAt: number;
  result: TimedLyricsResult | null;
};

type LyricsLookupParams = {
  track: string;
  artist: string;
  album?: string;
  durationMs?: number | null;
  artistIds?: string[];
  accessToken: string;
};

type LrcLibRecord = {
  trackName?: string;
  track_name?: string;
  artistName?: string;
  artist_name?: string;
  albumName?: string;
  album_name?: string;
  duration?: number;
  syncedLyrics?: string;
  synced_lyrics?: string;
  plainLyrics?: string;
  plain_lyrics?: string;
  instrumental?: boolean;
};

const LRCLIB_BASE = "https://lrclib.net/api";
const CACHE_TTL_HIT_MS = 1000 * 60 * 60 * 24 * 14;
const CACHE_TTL_MISS_MS = 1000 * 60 * 60 * 4;
const lyricsCache = new Map<string, CacheEntry>();

function buildCacheKey(params: LyricsLookupParams): string {
  return `${normalizeArtistName(params.artist)}|${normalizeTrackTitle(params.track)}`;
}

function readCached(key: string): TimedLyricsResult | null | undefined {
  const entry = lyricsCache.get(key);
  if (!entry) {
    return undefined;
  }
  if (Date.now() > entry.expiresAt) {
    lyricsCache.delete(key);
    return undefined;
  }
  return entry.result;
}

function writeCached(key: string, result: TimedLyricsResult | null) {
  lyricsCache.set(key, {
    expiresAt: Date.now() + (result ? CACHE_TTL_HIT_MS : CACHE_TTL_MISS_MS),
    result,
  });
}

function readString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readSyncedLyrics(record: LrcLibRecord): string {
  return readString(record.syncedLyrics) || readString(record.synced_lyrics);
}

function parseTimestamp(raw: string): number | null {
  const match = raw.match(/^(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/);
  if (!match) {
    return null;
  }

  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  const fractionRaw = match[3] ?? "0";
  const fraction = Number(fractionRaw.padEnd(3, "0"));
  if (
    Number.isNaN(minutes) ||
    Number.isNaN(seconds) ||
    Number.isNaN(fraction)
  ) {
    return null;
  }

  return minutes * 60_000 + seconds * 1000 + fraction;
}

function parseLrc(input: string): TimedLyricLine[] {
  const lines: TimedLyricLine[] = [];
  for (const rawLine of input.split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(/\[([^\]]+)\]/g)];
    if (matches.length === 0) {
      continue;
    }

    const text = rawLine.replace(/\[[^\]]+\]/g, "").trim();
    if (!text) {
      continue;
    }

    for (const match of matches) {
      const startMs = parseTimestamp(match[1]);
      if (startMs === null) {
        continue;
      }
      lines.push({ startMs, text });
    }
  }

  return lines.sort((a, b) => a.startMs - b.startMs);
}

function scoreRecord(record: LrcLibRecord, params: LyricsLookupParams): number {
  const trackName = readString(record.trackName) || readString(record.track_name);
  const artistName =
    readString(record.artistName) || readString(record.artist_name);
  const albumName = readString(record.albumName) || readString(record.album_name);

  const trackScore = compositeSimilarity(
    normalizeTrackTitle(trackName),
    normalizeTrackTitle(params.track),
  );
  const artistScore = compositeSimilarity(
    normalizeArtistName(artistName),
    normalizeArtistName(params.artist),
  );
  const albumScore =
    params.album && albumName
      ? compositeSimilarity(
          normalizeTrackTitle(albumName),
          normalizeTrackTitle(params.album),
        )
      : 0.5;

  let score = trackScore * 0.55 + artistScore * 0.35 + albumScore * 0.1;
  if (readSyncedLyrics(record)) {
    score += 0.15;
  }
  if (record.instrumental) {
    score -= 0.5;
  }
  return score;
}

async function fetchArtistGenres(
  artistIds: string[],
  accessToken: string,
): Promise<string[]> {
  if (artistIds.length === 0) {
    return [];
  }

  const ids = [...new Set(artistIds)].slice(0, 3);
  const response = await spotifyApiRequest(
    `/artists?ids=${encodeURIComponent(ids.join(","))}`,
    accessToken,
  );

  if (!response.ok) {
    return [];
  }

  const json = (await response.json()) as {
    artists?: Array<{ genres?: string[] | null }>;
  };

  const genres = (json.artists ?? [])
    .flatMap((artist) => artist.genres ?? [])
    .filter((genre): genre is string => typeof genre === "string" && genre.length > 0);

  return [...new Set(genres)];
}

function classifyStyle(genres: string[]): LyricsVisualStyle {
  const normalized = genres.map((genre) => genre.toLowerCase());
  if (
    normalized.some((genre) =>
      /(metal|hard rock|deathcore|black metal|punk|hardcore)/.test(genre),
    )
  ) {
    return "metal";
  }
  if (
    normalized.some((genre) =>
      /(indie|folk|alternative|singer-songwriter|shoegaze|lo-fi)/.test(genre),
    )
  ) {
    return "indie";
  }
  if (
    normalized.some((genre) =>
      /(hip hop|rap|grime|trap|drill|boom bap)/.test(genre),
    )
  ) {
    return "pulse";
  }
  if (
    normalized.some((genre) =>
      /(electronic|house|dance|edm|techno|synth|hyperpop)/.test(genre),
    )
  ) {
    return "neon";
  }
  return "default";
}

async function fetchLrcLibCandidates(
  params: LyricsLookupParams,
): Promise<LrcLibRecord[]> {
  const search = new URLSearchParams({
    track_name: params.track,
    artist_name: params.artist,
  });

  if (params.album) {
    search.set("album_name", params.album);
  }

  if (params.durationMs) {
    search.set("duration", String(Math.round(params.durationMs / 1000)));
  }

  const directResponse = await fetch(`${LRCLIB_BASE}/get?${search.toString()}`, {
    cache: "no-store",
  });
  if (directResponse.ok) {
    const direct = (await directResponse.json()) as LrcLibRecord;
    return [direct];
  }

  const searchResponse = await fetch(
    `${LRCLIB_BASE}/search?${search.toString()}`,
    { cache: "no-store" },
  );
  if (!searchResponse.ok) {
    return [];
  }

  const results = (await searchResponse.json()) as LrcLibRecord[] | null;
  return Array.isArray(results) ? results : [];
}

export async function findTimedLyrics(
  params: LyricsLookupParams,
): Promise<TimedLyricsResult | null> {
  const cacheKey = buildCacheKey(params);
  const cached = readCached(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const [genres, candidates] = await Promise.all([
    fetchArtistGenres(params.artistIds ?? [], params.accessToken),
    fetchLrcLibCandidates(params),
  ]);

  const bestRecord = candidates
    .map((record) => ({
      record,
      score: scoreRecord(record, params),
    }))
    .sort((left, right) => right.score - left.score)[0];

  if (!bestRecord || bestRecord.score < 0.72) {
    writeCached(cacheKey, null);
    return null;
  }

  const syncedLyrics = readSyncedLyrics(bestRecord.record);
  const lines = parseLrc(syncedLyrics);
  if (lines.length === 0) {
    writeCached(cacheKey, null);
    return null;
  }

  const result: TimedLyricsResult = {
    artist: params.artist,
    track: params.track,
    provider: "lrclib",
    style: classifyStyle(genres),
    genres,
    lines,
    synced: true,
  };

  writeCached(cacheKey, result);
  return result;
}
