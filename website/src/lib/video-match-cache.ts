import { promises as fs } from "node:fs";
import path from "node:path";

import { normalizeTrackArtistKey } from "./video-normalize";

export type VideoMatchSource =
  | "audiodb"
  | "musicbrainz"
  | "local-dataset"
  | "known-video-catalog"
  | "youtube-search"
  | "quota-fallback"
  | "no-match";

export type VideoMatchRecord = {
  key: string;
  track: string;
  artist: string;
  allowLive: boolean;
  videoId: string | null;
  title: string | null;
  channelTitle: string | null;
  tags: string[];
  source: VideoMatchSource;
  reason: string | null;
  updatedAt: number;
  verifiedAt: number | null;
};

type PersistedCacheShape = {
  version: number;
  records: VideoMatchRecord[];
};

const SUCCESS_TTL_MS = 1000 * 60 * 60 * 24 * 90;
const MISS_TTL_MS = 1000 * 60 * 60 * 12;
const QUOTA_FALLBACK_TTL_MS = 1000 * 60 * 5;
const VERIFY_TTL_MS = 1000 * 60 * 60 * 24;
const MAX_RECORDS = 5000;
const DEFAULT_CACHE_FILE = path.join(
  process.cwd(),
  ".cache",
  "video-match-cache.json",
);

const cacheFile = process.env.VIDEO_MATCH_CACHE_FILE?.trim() || DEFAULT_CACHE_FILE;
const cacheStore = new Map<string, VideoMatchRecord>();

let loadPromise: Promise<void> | null = null;
let writeInFlight: Promise<void> | null = null;
let persistenceDisabled = false;

export interface VideoMatchStore {
  get(params: {
    track: string;
    artist: string;
    allowLive: boolean;
  }): Promise<VideoMatchRecord | null>;
  upsert(params: {
    track: string;
    artist: string;
    allowLive: boolean;
    videoId: string | null;
    title: string | null;
    channelTitle: string | null;
    tags: string[];
    source: VideoMatchSource;
    reason: string | null;
    verifiedAt: number | null;
  }): Promise<VideoMatchRecord>;
  delete(params: {
    track: string;
    artist: string;
    allowLive: boolean;
  }): Promise<void>;
}

let customStore: VideoMatchStore | null = null;

export function setVideoMatchStore(store: VideoMatchStore | null): void {
  customStore = store;
}

function ttlMsForRecord(record: VideoMatchRecord): number {
  if (record.source === "quota-fallback") {
    return QUOTA_FALLBACK_TTL_MS;
  }
  return record.videoId ? SUCCESS_TTL_MS : MISS_TTL_MS;
}

function isExpired(record: VideoMatchRecord, now: number): boolean {
  return now - record.updatedAt > ttlMsForRecord(record);
}

function toRecordArray(): VideoMatchRecord[] {
  const now = Date.now();
  const list = [...cacheStore.values()].filter((item) => !isExpired(item, now));
  list.sort((a, b) => b.updatedAt - a.updatedAt);
  return list.slice(0, MAX_RECORDS);
}

function applyRecordArray(records: VideoMatchRecord[]): void {
  cacheStore.clear();
  const now = Date.now();
  for (const record of records) {
    if (!record?.key || isExpired(record, now)) {
      continue;
    }
    cacheStore.set(record.key, {
      ...record,
      tags: Array.isArray(record.tags) ? record.tags : [],
    });
  }
}

function isReadOnlyError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return message.includes("read-only") || message.includes("operation not permitted");
}

async function loadFromDiskOnce(): Promise<void> {
  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    if (persistenceDisabled) {
      return;
    }

    try {
      const raw = await fs.readFile(cacheFile, "utf8");
      const parsed = JSON.parse(raw) as PersistedCacheShape;
      if (!parsed || !Array.isArray(parsed.records)) {
        return;
      }
      applyRecordArray(parsed.records);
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
      const payload: PersistedCacheShape = {
        version: 1,
        records: toRecordArray(),
      };
      await fs.mkdir(path.dirname(cacheFile), { recursive: true });
      await fs.writeFile(cacheFile, JSON.stringify(payload, null, 2), "utf8");
    } catch (error) {
      if (isReadOnlyError(error)) {
        persistenceDisabled = true;
      }
    } finally {
      writeInFlight = null;
    }
  })();
}

export function makeVideoMatchKey(params: {
  track: string;
  artist: string;
  allowLive: boolean;
}): string {
  return normalizeTrackArtistKey(params);
}

export async function getVideoMatchRecord(params: {
  track: string;
  artist: string;
  allowLive: boolean;
}): Promise<VideoMatchRecord | null> {
  if (customStore) {
    return customStore.get(params);
  }

  await loadFromDiskOnce();

  const key = makeVideoMatchKey(params);
  const record = cacheStore.get(key);
  if (!record) {
    return null;
  }

  if (isExpired(record, Date.now())) {
    cacheStore.delete(key);
    persistSoon();
    return null;
  }

  return {
    ...record,
    tags: [...record.tags],
  };
}

export async function upsertVideoMatchRecord(params: {
  track: string;
  artist: string;
  allowLive: boolean;
  videoId: string | null;
  title: string | null;
  channelTitle: string | null;
  tags: string[];
  source: VideoMatchSource;
  reason: string | null;
  verifiedAt: number | null;
}): Promise<VideoMatchRecord> {
  if (customStore) {
    return customStore.upsert(params);
  }

  await loadFromDiskOnce();

  const key = makeVideoMatchKey(params);
  const record: VideoMatchRecord = {
    key,
    track: params.track,
    artist: params.artist,
    allowLive: params.allowLive,
    videoId: params.videoId,
    title: params.title,
    channelTitle: params.channelTitle,
    tags: [...params.tags],
    source: params.source,
    reason: params.reason,
    verifiedAt: params.verifiedAt,
    updatedAt: Date.now(),
  };

  cacheStore.set(key, record);
  const records = toRecordArray();
  applyRecordArray(records);
  persistSoon();
  return {
    ...record,
    tags: [...record.tags],
  };
}

export async function deleteVideoMatchRecord(params: {
  track: string;
  artist: string;
  allowLive: boolean;
}): Promise<void> {
  if (customStore) {
    await customStore.delete(params);
    return;
  }

  await loadFromDiskOnce();
  const key = makeVideoMatchKey(params);
  cacheStore.delete(key);
  persistSoon();
}

export function shouldRevalidateVideoId(record: VideoMatchRecord): boolean {
  if (!record.videoId) {
    return false;
  }
  if (!record.verifiedAt) {
    return true;
  }
  return Date.now() - record.verifiedAt > VERIFY_TTL_MS;
}
