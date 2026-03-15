import { promises as fs } from "node:fs";
import path from "node:path";

import {
  compositeSimilarity,
  normalizeArtistName,
  normalizeTrackTitle,
} from "./video-normalize";

export type KnownYouTubeVideoRecord = {
  videoId: string;
  title: string;
  channelTitle: string | null;
  tags: string[];
  privacyStatus: string | null;
  embeddable: boolean;
  updatedAt: number;
};

type PersistedCatalogShape = {
  version: number;
  records: KnownYouTubeVideoRecord[];
};

type KnownVideoCandidate = {
  videoId: string;
  title: string;
  channelTitle: string | null;
  tags: string[];
  score: number;
};

const DEFAULT_CATALOG_FILE = path.join(
  process.cwd(),
  ".cache",
  "youtube-video-catalog.json",
);
const catalogFile =
  process.env.YOUTUBE_VIDEO_CATALOG_FILE?.trim() || DEFAULT_CATALOG_FILE;
const MAX_RECORDS = 10_000;
const NEGATIVE_SIGNALS = [
  "lyrics",
  "lyric video",
  "audio",
  "cover",
  "reaction",
  "nightcore",
  "sped up",
  "slowed",
  "remix",
  "fan made",
];

const catalogStore = new Map<string, KnownYouTubeVideoRecord>();

let loadPromise: Promise<void> | null = null;
let writeInFlight: Promise<void> | null = null;
let persistenceDisabled = false;

function isReadOnlyError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return message.includes("read-only") || message.includes("operation not permitted");
}

function cleanTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const tag of tags) {
    const value = tag.trim();
    if (!value) {
      continue;
    }
    const key = value.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    cleaned.push(value);
  }

  return cleaned.slice(0, 60);
}

async function loadCatalogOnce(): Promise<void> {
  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    if (persistenceDisabled) {
      return;
    }

    try {
      const raw = await fs.readFile(catalogFile, "utf8");
      const parsed = JSON.parse(raw) as PersistedCatalogShape;
      if (!parsed || !Array.isArray(parsed.records)) {
        return;
      }

      catalogStore.clear();
      for (const record of parsed.records) {
        if (!record?.videoId || !record.title) {
          continue;
        }
        catalogStore.set(record.videoId, {
          videoId: record.videoId,
          title: record.title,
          channelTitle: record.channelTitle ?? null,
          tags: cleanTags(Array.isArray(record.tags) ? record.tags : []),
          privacyStatus: record.privacyStatus ?? null,
          embeddable: record.embeddable !== false,
          updatedAt: Number(record.updatedAt) || Date.now(),
        });
      }
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        (error as { code?: string }).code === "ENOENT"
      ) {
        return;
      }
      if (isReadOnlyError(error)) {
        persistenceDisabled = true;
      }
    }
  })();

  return loadPromise;
}

function persistSoon(): void {
  if (persistenceDisabled || writeInFlight) {
    return;
  }

  writeInFlight = (async () => {
    try {
      const records = [...catalogStore.values()]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_RECORDS);
      const payload: PersistedCatalogShape = {
        version: 1,
        records,
      };
      await fs.mkdir(path.dirname(catalogFile), { recursive: true });
      await fs.writeFile(catalogFile, JSON.stringify(payload, null, 2), "utf8");
    } catch (error) {
      if (isReadOnlyError(error)) {
        persistenceDisabled = true;
      }
    } finally {
      writeInFlight = null;
    }
  })();
}

function hasAnySignal(text: string, signals: string[]): boolean {
  const lower = text.toLowerCase();
  return signals.some((signal) => lower.includes(signal));
}

function computeKnownVideoScore(params: {
  record: KnownYouTubeVideoRecord;
  artist: string;
  track: string;
  album?: string;
  allowLive: boolean;
}): number {
  const artistNeedle = normalizeArtistName(params.artist);
  const trackNeedle = normalizeTrackTitle(params.track);
  const albumNeedle = normalizeTrackTitle(params.album ?? "");
  const queryNeedle = [artistNeedle, trackNeedle, albumNeedle].filter(Boolean).join(" ");

  const normalizedTitle = normalizeTrackTitle(params.record.title);
  const normalizedChannel = normalizeArtistName(params.record.channelTitle ?? "");
  const normalizedTags = params.record.tags
    .map((tag) => normalizeTrackTitle(tag))
    .filter(Boolean)
    .join(" ");
  const haystack = [normalizedChannel, normalizedTitle, normalizedTags]
    .filter(Boolean)
    .join(" ");
  const rawCombined = [
    params.record.title,
    params.record.channelTitle ?? "",
    params.record.tags.join(" "),
  ]
    .join(" ")
    .toLowerCase();

  let score = compositeSimilarity(queryNeedle, haystack) * 68;

  if (trackNeedle && normalizedTitle.includes(trackNeedle)) {
    score += 18;
  }
  if (trackNeedle && normalizedTags.includes(trackNeedle)) {
    score += 10;
  }
  if (artistNeedle && haystack.includes(artistNeedle)) {
    score += 14;
  }
  if (
    rawCombined.includes("official music video") ||
    rawCombined.includes("official video")
  ) {
    score += 18;
  } else if (rawCombined.includes("official")) {
    score += 8;
  }
  if (rawCombined.includes("vevo")) {
    score += 10;
  }
  if (hasAnySignal(rawCombined, NEGATIVE_SIGNALS)) {
    score -= 22;
  }
  if (!params.allowLive && rawCombined.includes("live")) {
    score -= 18;
  }
  if ((params.record.channelTitle ?? "").toLowerCase().endsWith(" - topic")) {
    score -= 20;
  }

  return score;
}

export async function getKnownYouTubeVideoRecord(
  videoId: string,
): Promise<KnownYouTubeVideoRecord | null> {
  await loadCatalogOnce();
  const record = catalogStore.get(videoId);
  return record ? { ...record, tags: [...record.tags] } : null;
}

export async function upsertKnownYouTubeVideoRecord(params: {
  videoId: string;
  title: string;
  channelTitle: string | null;
  tags?: string[];
  privacyStatus?: string | null;
  embeddable: boolean;
}): Promise<KnownYouTubeVideoRecord> {
  await loadCatalogOnce();

  const nextRecord: KnownYouTubeVideoRecord = {
    videoId: params.videoId,
    title: params.title.trim() || "YouTube video",
    channelTitle: params.channelTitle?.trim() || null,
    tags: cleanTags(params.tags ?? []),
    privacyStatus: params.privacyStatus ?? null,
    embeddable: params.embeddable,
    updatedAt: Date.now(),
  };

  catalogStore.set(nextRecord.videoId, nextRecord);
  persistSoon();
  return { ...nextRecord, tags: [...nextRecord.tags] };
}

export async function findBestKnownYouTubeVideoMatch(params: {
  artist: string;
  track: string;
  album?: string;
  allowLive: boolean;
  minScore?: number;
}): Promise<KnownVideoCandidate | null> {
  await loadCatalogOnce();

  const minScore = params.minScore ?? 46;
  let best: KnownVideoCandidate | null = null;

  for (const record of catalogStore.values()) {
    if (record.embeddable === false) {
      continue;
    }
    if (record.privacyStatus && record.privacyStatus !== "public") {
      continue;
    }

    const score = computeKnownVideoScore({
      record,
      artist: params.artist,
      track: params.track,
      album: params.album,
      allowLive: params.allowLive,
    });
    if (score < minScore) {
      continue;
    }

    if (!best || score > best.score) {
      best = {
        videoId: record.videoId,
        title: record.title,
        channelTitle: record.channelTitle,
        tags: [...record.tags],
        score,
      };
    }
  }

  return best;
}
