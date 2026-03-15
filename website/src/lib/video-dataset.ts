import { promises as fs } from "node:fs";
import path from "node:path";

import {
  compositeSimilarity,
  normalizeArtistName,
  normalizeTrackArtistKey,
  normalizeTrackTitle,
} from "./video-normalize";
import { extractYouTubeVideoId } from "./video-metadata-sources";

type VideoDatasetRow = {
  artist: string;
  track: string;
  youtubeVideoId: string;
  source?: string;
  confidence?: number;
};

export type DatasetMatch = {
  videoId: string;
  source: string;
  confidence: number;
  title: string;
};

type DatasetState = {
  loaded: boolean;
  rows: VideoDatasetRow[];
};

const DEFAULT_DATASET_FILE = path.join(
  process.cwd(),
  "data",
  "video-dataset.json",
);
const datasetFile = process.env.VIDEO_DATASET_FILE?.trim() || DEFAULT_DATASET_FILE;
const state: DatasetState = { loaded: false, rows: [] };

function toNormalizedKey(row: VideoDatasetRow, allowLive: boolean): string {
  return normalizeTrackArtistKey({
    artist: row.artist,
    track: row.track,
    allowLive,
  });
}

async function loadDatasetOnce(): Promise<void> {
  if (state.loaded) {
    return;
  }
  state.loaded = true;

  try {
    const raw = await fs.readFile(datasetFile, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      state.rows = [];
      return;
    }

    state.rows = parsed
      .filter(
        (row): row is VideoDatasetRow =>
          !!row &&
          typeof row === "object" &&
          typeof (row as VideoDatasetRow).artist === "string" &&
          typeof (row as VideoDatasetRow).track === "string" &&
          typeof (row as VideoDatasetRow).youtubeVideoId === "string",
      )
      .map((row) => ({
        artist: row.artist.trim(),
        track: row.track.trim(),
        youtubeVideoId: row.youtubeVideoId.trim(),
        source: row.source?.trim() || "local-dataset",
        confidence: row.confidence,
      }));
  } catch {
    state.rows = [];
  }
}

export async function findVideoFromLocalDataset(params: {
  artist: string;
  track: string;
  allowLive: boolean;
}): Promise<DatasetMatch | null> {
  await loadDatasetOnce();
  if (state.rows.length === 0) {
    return null;
  }

  const targetTrack = normalizeTrackTitle(params.track);
  const targetArtist = normalizeArtistName(params.artist);
  const targetKey = normalizeTrackArtistKey({
    artist: params.artist,
    track: params.track,
    allowLive: params.allowLive,
  });

  let best: DatasetMatch | null = null;
  let bestScore = 0;

  for (const row of state.rows) {
    const videoId = extractYouTubeVideoId(row.youtubeVideoId);
    if (!videoId) {
      continue;
    }

    const rowTrack = normalizeTrackTitle(row.track);
    const rowArtist = normalizeArtistName(row.artist);
    const rowKey = toNormalizedKey(row, params.allowLive);

    let score = compositeSimilarity(`${targetArtist} ${targetTrack}`, `${rowArtist} ${rowTrack}`);
    if (rowKey === targetKey) {
      score += 0.35;
    }

    const providerConfidence =
      typeof row.confidence === "number"
        ? Math.max(0, Math.min(1, row.confidence))
        : 0.6;
    score = score * 0.8 + providerConfidence * 0.2;

    if (score <= bestScore) {
      continue;
    }

    bestScore = score;
    best = {
      videoId,
      source: row.source ?? "local-dataset",
      confidence: score,
      title: `${row.artist} - ${row.track}`,
    };
  }

  return bestScore >= 0.78 ? best : null;
}
