import { normalizeArtistName, normalizeTrackTitle } from "./video-normalize";

type AudioDbTrack = {
  strTrack?: string;
  strArtist?: string;
  strMusicVid?: string;
  strMusicVidCompany?: string;
};

type AudioDbResponse = {
  track?: AudioDbTrack[] | null;
};

type MusicBrainzRecordingSearchResponse = {
  recordings?: Array<{
    id?: string;
    title?: string;
    score?: string;
  }>;
};

type MusicBrainzRecordingResponse = {
  relations?: Array<{
    type?: string;
    url?: { resource?: string };
  }>;
};

export type MetadataVideoResult = {
  videoId: string;
  title: string | null;
  channelTitle: string | null;
  source: "audiodb" | "musicbrainz";
};

const MUSICBRAINZ_BASE = "https://musicbrainz.org/ws/2";
const AUDIODB_SEARCH_ENDPOINT = "https://theaudiodb.com/api/v1/json/2/searchtrack.php";
const REQUEST_TIMEOUT_MS = 7000;

function includesLiveSignals(value: string): boolean {
  return /\b(live|concert|session|acoustic|tiny desk|mtv unplugged)\b/i.test(value);
}

function withTimeoutSignal(timeoutMs: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), timeoutMs);
  return controller.signal;
}

export function extractYouTubeVideoId(input: string | null | undefined): string | null {
  if (!input) {
    return null;
  }

  const raw = input.trim();
  if (!raw) {
    return null;
  }

  const bareIdMatch = raw.match(/^[a-zA-Z0-9_-]{11}$/);
  if (bareIdMatch) {
    return bareIdMatch[0];
  }

  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }

    if (host.endsWith("youtube.com") || host.endsWith("youtube-nocookie.com")) {
      const v = url.searchParams.get("v");
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) {
        return v;
      }

      const parts = url.pathname.split("/").filter(Boolean);
      const markerIndex = parts.findIndex((part) =>
        ["embed", "shorts", "live"].includes(part),
      );
      if (markerIndex >= 0 && parts[markerIndex + 1]) {
        const id = parts[markerIndex + 1];
        return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
      }
    }
  } catch {
    const embedded = raw.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
    if (embedded?.[1]) {
      return embedded[1];
    }
  }

  return null;
}

async function lookupFromAudioDb(params: {
  track: string;
  artist: string;
  allowLive: boolean;
}): Promise<MetadataVideoResult | null> {
  const url = new URL(AUDIODB_SEARCH_ENDPOINT);
  url.searchParams.set("s", params.artist);
  url.searchParams.set("t", params.track);

  const response = await fetch(url.toString(), {
    cache: "force-cache",
    signal: withTimeoutSignal(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    return null;
  }

  const json = (await response.json()) as AudioDbResponse;
  const tracks = json.track ?? [];
  const trackNeedle = normalizeTrackTitle(params.track);
  const artistNeedle = normalizeArtistName(params.artist);

  for (const item of tracks) {
    const videoId = extractYouTubeVideoId(item.strMusicVid);
    if (!videoId) {
      continue;
    }

    const dbTrack = normalizeTrackTitle(item.strTrack ?? "");
    const dbArtist = normalizeArtistName(item.strArtist ?? "");
    const candidateText = `${item.strTrack ?? ""} ${item.strArtist ?? ""} ${
      item.strMusicVid ?? ""
    }`;

    if (!params.allowLive && includesLiveSignals(candidateText)) {
      continue;
    }

    const trackMatches =
      !trackNeedle || !dbTrack || dbTrack.includes(trackNeedle) || trackNeedle.includes(dbTrack);
    const artistMatches =
      !artistNeedle ||
      !dbArtist ||
      dbArtist.includes(artistNeedle) ||
      artistNeedle.includes(dbArtist);

    if (!trackMatches || !artistMatches) {
      continue;
    }

    return {
      videoId,
      title:
        [item.strArtist, item.strTrack].filter(Boolean).join(" - ") || "Music video",
      channelTitle: item.strMusicVidCompany ?? null,
      source: "audiodb",
    };
  }

  return null;
}

async function lookupFromMusicBrainz(params: {
  track: string;
  artist: string;
  allowLive: boolean;
}): Promise<MetadataVideoResult | null> {
  const search = new URL(`${MUSICBRAINZ_BASE}/recording`);
  search.searchParams.set(
    "query",
    `recording:"${params.track}" AND artist:"${params.artist}"`,
  );
  search.searchParams.set("fmt", "json");
  search.searchParams.set("limit", "4");

  const userAgent = `SpotifyVideoSync/1.0 (${
    process.env.APP_BASE_URL ?? "http://localhost:3000"
  })`;

  const searchResponse = await fetch(search.toString(), {
    headers: {
      "User-Agent": userAgent,
      Accept: "application/json",
    },
    cache: "force-cache",
    signal: withTimeoutSignal(REQUEST_TIMEOUT_MS),
  });

  if (!searchResponse.ok) {
    return null;
  }

  const searchJson =
    (await searchResponse.json()) as MusicBrainzRecordingSearchResponse;
  const candidates = (searchJson.recordings ?? [])
    .map((item) => ({
      id: item.id ?? "",
      title: item.title ?? null,
      score: Number(item.score ?? "0"),
    }))
    .filter((item) => !!item.id && item.score >= 60)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  for (const candidate of candidates) {
    const detailResponse = await fetch(
      `${MUSICBRAINZ_BASE}/recording/${candidate.id}?inc=url-rels&fmt=json`,
      {
        headers: {
          "User-Agent": userAgent,
          Accept: "application/json",
        },
        cache: "force-cache",
        signal: withTimeoutSignal(REQUEST_TIMEOUT_MS),
      },
    );

    if (!detailResponse.ok) {
      continue;
    }

    const detailJson = (await detailResponse.json()) as MusicBrainzRecordingResponse;
    for (const relation of detailJson.relations ?? []) {
      const resource = relation.url?.resource ?? "";
      const videoId = extractYouTubeVideoId(resource);
      if (!videoId) {
        continue;
      }

      const relationText = `${relation.type ?? ""} ${resource}`;
      if (!params.allowLive && includesLiveSignals(relationText)) {
        continue;
      }

      return {
        videoId,
        title: candidate.title ?? `${params.artist} - ${params.track}`,
        channelTitle: null,
        source: "musicbrainz",
      };
    }
  }

  return null;
}

export async function findVideoFromMetadataSources(params: {
  track: string;
  artist: string;
  allowLive: boolean;
}): Promise<MetadataVideoResult | null> {
  try {
    const audioDb = await lookupFromAudioDb(params);
    if (audioDb) {
      return audioDb;
    }
  } catch {
    // Continue to next provider.
  }

  try {
    const musicBrainz = await lookupFromMusicBrainz(params);
    if (musicBrainz) {
      return musicBrainz;
    }
  } catch {
    // Continue to YouTube search fallback.
  }

  return null;
}
