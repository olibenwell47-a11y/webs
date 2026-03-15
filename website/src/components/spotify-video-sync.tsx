"use client";

import type { CSSProperties } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type PlaybackTrack = {
  id: string | null;
  name: string;
  artists: string[];
  artistIds: string[];
  album: string | null;
  coverUrl: string | null;
  durationMs: number | null;
  uri: string | null;
  externalUrl: string | null;
  type: string;
};

type PlaybackStatus = {
  connected: boolean;
  hasActiveDevice: boolean;
  isPlaying: boolean;
  deviceName: string | null;
  deviceId: string | null;
  progressMs: number;
  currentlyPlaying: PlaybackTrack | null;
  queue: PlaybackTrack[];
};

type YouTubeLookup = {
  videoId: string;
  title: string;
  channelTitle: string | null;
  reason?: string | null;
};

type FallbackLoop = {
  title: string;
  artistText: string;
  coverUrl: string | null;
};

type LyricLine = {
  startMs: number;
  text: string;
};

type LyricsVisualStyle = "default" | "metal" | "indie" | "pulse" | "neon";

type TimedLyrics = {
  trackKey: string;
  provider: string;
  style: LyricsVisualStyle;
  genres: string[];
  lines: LyricLine[];
};

type PrefetchResult = {
  key: string;
  videoId: string | null;
  title: string | null;
  channelTitle: string | null;
  reason: string | null;
  source?: string;
};

type ThemeName = "gemini" | "pinterest" | "klein" | "cubism";
type PaletteName = "dark" | "light" | "sepia" | "synthwave";
type FallbackEffectName =
  | "drift"
  | "tilt"
  | "prism"
  | "cutup"
  | "halo"
  | "scanner";

const POLL_INTERVAL_MS = 3000;
const THEME_STORAGE_KEY = "spotify-video-sync-theme";
const PALETTE_STORAGE_KEY = "spotify-video-sync-palette";
const FALLBACK_EFFECT_ROTATE_MS = 10000;
const FALLBACK_EFFECTS: FallbackEffectName[] = [
  "drift",
  "tilt",
  "prism",
  "halo",
  "scanner",
];
const THEME_OPTIONS: Array<{
  value: ThemeName;
  label: string;
  description: string;
}> = [
  {
    value: "gemini",
    label: "Aurora Glass",
    description: "Rounded glow, polished glass, clean sci-fi calm.",
  },
  {
    value: "pinterest",
    label: "Editorial Ember",
    description: "Soft editorial cards with warm print-like polish.",
  },
  {
    value: "klein",
    label: "Blue Velvet",
    description: "Ultramarine gallery mood with luxe curved framing.",
  },
  {
    value: "cubism",
    label: "Shatterframe",
    description: "Jagged geometry, cut-corner controls, fractured planes.",
  },
];
const PALETTE_OPTIONS: Array<{
  value: PaletteName;
  label: string;
  description: string;
}> = [
  {
    value: "dark",
    label: "Dark",
    description: "Default cinematic contrast.",
  },
  {
    value: "light",
    label: "Light",
    description: "Bright, airy studio palette.",
  },
  {
    value: "sepia",
    label: "Sepia",
    description: "Warm editorial paper tones.",
  },
  {
    value: "synthwave",
    label: "Synthwave",
    description: "High-color night neon palette.",
  },
];
const SIDE_ADS = [
  {
    title: "Pro Headphones",
    description: "Upgrade your listening setup with studio sound and low-latency audio.",
    cta: "Shop Audio",
    href: "https://www.spotify.com/premium/",
  },
  {
    title: "Concert Finder",
    description: "Track upcoming live events based on your current Spotify favorites.",
    cta: "Find Events",
    href: "https://www.songkick.com/",
  },
  {
    title: "Vinyl Club",
    description: "Get a monthly vinyl drop featuring top tracks from your queue.",
    cta: "Explore Vinyl",
    href: "https://www.discogs.com/",
  },
];

async function parseJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { error: text };
  }
}

function formatArtists(track: PlaybackTrack | null): string {
  if (!track || !Array.isArray(track.artists)) return "Unknown artist";
  return track.artists.length > 0 ? track.artists.join(", ") : "Unknown artist";
}

function buildTrackKey(track: PlaybackTrack): string {
  const artists = Array.isArray(track.artists) ? track.artists : [];
  const trackName = typeof track.name === "string" ? track.name : "Unknown title";
  return track.id ?? `${trackName}:${artists.join("|")}`;
}

function buildLookupCacheKey(track: PlaybackTrack, allowLive: boolean): string {
  return `${buildTrackKey(track)}|live:${allowLive ? "1" : "0"}`;
}

function messageFromError(caught: unknown, fallback: string): string {
  return caught instanceof Error ? caught.message : fallback;
}

function isNonFatalSpotifyRestriction(message: string): boolean {
  return (
    message.includes("Restriction violated") ||
    message.includes('"status":403') ||
    message.includes("Player command failed")
  );
}

function isYouTubeQuotaIssue(message: string): boolean {
  const text = message.toLowerCase();
  return text.includes("quota");
}

function isThemeName(value: string | null): value is ThemeName {
  return THEME_OPTIONS.some((option) => option.value === value);
}

function isPaletteName(value: string | null): value is PaletteName {
  return PALETTE_OPTIONS.some((option) => option.value === value);
}

function isLyricsStyle(value: string): value is LyricsVisualStyle {
  return ["default", "metal", "indie", "pulse", "neon"].includes(value);
}

function shuffleEffects(): FallbackEffectName[] {
  const effects = [...FALLBACK_EFFECTS];
  for (let index = effects.length - 1; index > 0; index -= 1) {
    const nextIndex = Math.floor(Math.random() * (index + 1));
    [effects[index], effects[nextIndex]] = [effects[nextIndex], effects[index]];
  }
  return effects;
}

export default function SpotifyVideoSync() {
  const [status, setStatus] = useState<PlaybackStatus | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [videoLabel, setVideoLabel] = useState<string | null>(null);
  const [fallbackLoop, setFallbackLoop] = useState<FallbackLoop | null>(null);
  const [timedLyrics, setTimedLyrics] = useState<TimedLyrics | null>(null);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [allowLivePerformances, setAllowLivePerformances] = useState(false);
  const [theme, setTheme] = useState<ThemeName>("gemini");
  const [palette, setPalette] = useState<PaletteName>("dark");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fallbackEffectOrder, setFallbackEffectOrder] =
    useState<FallbackEffectName[]>(FALLBACK_EFFECTS);
  const [fallbackEffectIndex, setFallbackEffectIndex] = useState(0);
  const [playbackClock, setPlaybackClock] = useState({
    trackKey: null as string | null,
    progressMs: 0,
    capturedAt: Date.now(),
    isPlaying: false,
  });
  const [clockNow, setClockNow] = useState(() => Date.now());
  const fallbackEffectSeed = fallbackLoop
    ? `${fallbackLoop.title}|${fallbackLoop.coverUrl ?? ""}`
    : null;

  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<{ destroy: () => void } | null>(null);
  const youtubeApiPromiseRef = useRef<Promise<void> | null>(null);
  const handlingVideoEndRef = useRef(false);
  const lastHandledTrackRef = useRef<string | null>(null);
  const switchingTrackRef = useRef(false);
  const prefetchedVideosRef = useRef<Record<string, PrefetchResult>>({});
  const prefetchInFlightRef = useRef<Set<string>>(new Set());
  const lyricsCacheRef = useRef<Record<string, TimedLyrics | null>>({});
  const activeMediaTrackRef = useRef<PlaybackTrack | null>(null);
  const youtubeQuotaExceededRef = useRef(false);
  const settingsPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    const storedPalette = window.localStorage.getItem(PALETTE_STORAGE_KEY);

    if (isThemeName(storedTheme)) {
      setTheme(storedTheme);
    }
    if (isPaletteName(storedPalette)) {
      setPalette(storedPalette);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    window.localStorage.setItem(PALETTE_STORAGE_KEY, palette);
  }, [palette]);

  useEffect(() => {
    if (!settingsOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (
        settingsPanelRef.current &&
        !settingsPanelRef.current.contains(event.target as Node)
      ) {
        setSettingsOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSettingsOpen(false);
      }
    };

    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleEscape);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [settingsOpen]);

  useEffect(() => {
    if (!fallbackEffectSeed) {
      return;
    }

    const shuffled = shuffleEffects();
    setFallbackEffectOrder(shuffled);
    setFallbackEffectIndex(0);

    const intervalId = window.setInterval(() => {
      setFallbackEffectIndex((current) => (current + 1) % shuffled.length);
    }, FALLBACK_EFFECT_ROTATE_MS);

    return () => window.clearInterval(intervalId);
  }, [fallbackEffectSeed]);

  const loadStatus = useCallback(async () => {
    const response = await fetch("/api/spotify/status", { cache: "no-store" });
    const json = await parseJson(response);

    if (response.status === 401) {
      setConnected(false);
      setStatus(null);
      setLoading(false);
      return;
    }

    if (!response.ok) {
      const message =
        typeof json === "object" && json && "error" in json
          ? String(json.error)
          : `Failed to fetch Spotify status (${response.status}).`;
      setError(message);
      setLoading(false);
      return;
    }

    const payload =
      typeof json === "object" && json ? (json as Partial<PlaybackStatus>) : {};
    const normalizedStatus: PlaybackStatus = {
      connected: payload.connected ?? true,
      hasActiveDevice: Boolean(payload.hasActiveDevice),
      isPlaying: Boolean(payload.isPlaying),
      deviceName: typeof payload.deviceName === "string" ? payload.deviceName : null,
      deviceId: typeof payload.deviceId === "string" ? payload.deviceId : null,
      progressMs:
        typeof payload.progressMs === "number" && Number.isFinite(payload.progressMs)
          ? payload.progressMs
          : 0,
      currentlyPlaying:
        payload.currentlyPlaying && typeof payload.currentlyPlaying === "object"
          ? (payload.currentlyPlaying as PlaybackTrack)
          : null,
      queue: Array.isArray(payload.queue)
        ? payload.queue.filter(
            (item): item is PlaybackTrack =>
              !!item && typeof item === "object" && "type" in item && "name" in item,
          )
        : [],
    };

    setError(null);
    setConnected(true);
    setStatus(normalizedStatus);
    setLoading(false);
  }, []);

  const postControl = useCallback(async (path: string, method: "PUT" | "POST") => {
    const response = await fetch(path, {
      method,
      cache: "no-store",
    });
    const json = await parseJson(response);
    if (!response.ok) {
      const message =
        typeof json === "object" && json && "error" in json
          ? String(json.error)
          : `Spotify command failed (${response.status}).`;
      throw new Error(message);
    }
  }, []);

  const fetchLyricsForTrack = useCallback(async (track: PlaybackTrack) => {
    const trackKey = buildTrackKey(track);
    const cached = lyricsCacheRef.current[trackKey];
    if (cached !== undefined) {
      setTimedLyrics(cached);
      return;
    }

    try {
      const query = new URLSearchParams({
        track: track.name,
        artist: track.artists[0] ?? "",
        album: track.album ?? "",
        durationMs: String(track.durationMs ?? 0),
        artistIds: track.artistIds.join(","),
      });

      const response = await fetch(`/api/lyrics?${query.toString()}`, {
        cache: "no-store",
      });
      const json = (await parseJson(response)) as
        | {
            provider?: string;
            style?: LyricsVisualStyle;
            genres?: string[];
            lines?: LyricLine[];
          }
        | { error?: string };

      if (
        !response.ok ||
        !("lines" in json) ||
        !Array.isArray(json.lines) ||
        json.lines.length === 0
      ) {
        lyricsCacheRef.current[trackKey] = null;
        setTimedLyrics(null);
        return;
      }

      const result: TimedLyrics = {
        trackKey,
        provider: typeof json.provider === "string" ? json.provider : "lrclib",
        style:
          typeof json.style === "string" && isLyricsStyle(json.style)
            ? json.style
            : "default",
        genres: Array.isArray(json.genres) ? json.genres : [],
        lines: json.lines
          .filter(
            (line): line is LyricLine =>
              !!line &&
              typeof line === "object" &&
              typeof line.startMs === "number" &&
              typeof line.text === "string",
          )
          .sort((left, right) => left.startMs - right.startMs),
      };

      lyricsCacheRef.current[trackKey] = result;
      setTimedLyrics(result);
    } catch {
      lyricsCacheRef.current[trackKey] = null;
      setTimedLyrics(null);
    }
  }, []);

  const ensureYouTubeApi = useCallback(() => {
    if (typeof window === "undefined") {
      return Promise.resolve();
    }

    if (window.YT?.Player) {
      return Promise.resolve();
    }

    if (!youtubeApiPromiseRef.current) {
      youtubeApiPromiseRef.current = new Promise<void>((resolve) => {
        const previous = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
          if (typeof previous === "function") {
            previous();
          }
          resolve();
        };

        const existing = document.querySelector(
          'script[src="https://www.youtube.com/iframe_api"]',
        );
        if (!existing) {
          const script = document.createElement("script");
          script.src = "https://www.youtube.com/iframe_api";
          script.async = true;
          document.body.appendChild(script);
        }
      });
    }

    return youtubeApiPromiseRef.current;
  }, []);

  const handleVideoEnd = useCallback(async () => {
    if (handlingVideoEndRef.current) {
      return;
    }

    handlingVideoEndRef.current = true;
    setBusyMessage("Video ended. Skipping Spotify to the next track...");
    try {
      await postControl("/api/spotify/next", "POST");
      await new Promise((resolve) => setTimeout(resolve, 600));
      try {
        await postControl("/api/spotify/play", "PUT");
      } catch (caught) {
        const message = messageFromError(caught, "Failed to resume playback.");
        if (isNonFatalSpotifyRestriction(message)) {
          setNotice(
            "Track advanced. Spotify blocked remote resume on this device, but playback should continue from your active Spotify device.",
          );
        } else {
          throw caught;
        }
      }
      setVideoId(null);
      setVideoLabel(null);
      setFallbackLoop(null);
      setTimedLyrics(null);
      activeMediaTrackRef.current = null;
      setBusyMessage(null);
      await loadStatus();
    } catch (caught) {
      const message = messageFromError(caught, "Failed to advance queue.");
      setBusyMessage(null);
      setError(message);
    } finally {
      handlingVideoEndRef.current = false;
    }
  }, [loadStatus, postControl]);

  const handleSkip = useCallback(async () => {
    setError(null);
    setNotice(null);
    setBusyMessage("Skipping to next song...");
    try {
      await postControl("/api/spotify/next", "POST");
      setVideoId(null);
      setVideoLabel(null);
      setFallbackLoop(null);
      setTimedLyrics(null);
      activeMediaTrackRef.current = null;
      lastHandledTrackRef.current = null;
      await loadStatus();
    } catch (caught) {
      const message = messageFromError(caught, "Failed to skip track.");
      if (isNonFatalSpotifyRestriction(message)) {
        setNotice(
          "Skip command went through, but Spotify blocked an additional remote command on this device.",
        );
      } else {
        setError(message);
      }
    } finally {
      setBusyMessage(null);
    }
  }, [loadStatus, postControl]);

  const activateFallbackLoop = useCallback(
    (track: PlaybackTrack, message: string) => {
      setVideoId(null);
      setVideoLabel(null);
      setTimedLyrics(null);
      activeMediaTrackRef.current = track;
      setFallbackLoop({
        title: track.name,
        artistText: formatArtists(track),
        coverUrl: track.coverUrl,
      });
      setNotice(message);
      setBusyMessage(null);
      setError(null);
      void fetchLyricsForTrack(track);
    },
    [fetchLyricsForTrack],
  );

  const startVideoForTrack = useCallback(
    async (track: PlaybackTrack) => {
      if (switchingTrackRef.current) {
        return;
      }
      if (track.type !== "track") {
        return;
      }

      const trackKey = buildTrackKey(track);
      const modeKey = `${trackKey}|live:${allowLivePerformances ? "1" : "0"}`;
      const prefetched = prefetchedVideosRef.current[modeKey];

      switchingTrackRef.current = true;

      setError(null);
      setNotice(null);
      setBusyMessage("Preparing media...");
      try {
        let lookup: YouTubeLookup | null = null;

        if (prefetched) {
          lookup = {
            videoId: prefetched.videoId ?? "",
            title: prefetched.title ?? "",
            channelTitle: prefetched.channelTitle,
            reason: prefetched.reason,
          };
        } else {
          const query = new URLSearchParams({
            track: track.name,
            artist: track.artists[0] ?? "",
            album: track.album ?? "",
            allowLive: allowLivePerformances ? "1" : "0",
          });
          const response = await fetch(`/api/youtube/video?${query.toString()}`, {
            cache: "no-store",
          });
          const json = (await parseJson(response)) as YouTubeLookup & {
            error?: string;
          };
          const errorMessage = json?.error ?? "No embeddable video found.";
          const quotaLimited =
            response.status === 429 || isYouTubeQuotaIssue(errorMessage);
          youtubeQuotaExceededRef.current = quotaLimited;

          lookup = response.ok
            ? json
            : {
                videoId: "",
                title: "",
                channelTitle: null,
                reason: errorMessage,
              };
        }

        if (!lookup.videoId) {
          if (!isYouTubeQuotaIssue(lookup.reason ?? "")) {
            youtubeQuotaExceededRef.current = false;
          }
          activateFallbackLoop(
            track,
            lookup.reason ??
              "No embeddable YouTube video was found. Showing a 10-second looping AI cover-art visual while Spotify continues.",
          );
          lastHandledTrackRef.current = modeKey;
          return;
        }

        setBusyMessage("Pausing Spotify and launching prepared video...");
        await postControl("/api/spotify/pause", "PUT");

        activeMediaTrackRef.current = track;
        setFallbackLoop(null);
        setTimedLyrics(null);
        setVideoId(lookup.videoId);
        setVideoLabel(lookup.title || "YouTube playback");
        youtubeQuotaExceededRef.current = false;
        setNotice(null);
        setBusyMessage(null);
        lastHandledTrackRef.current = modeKey;
      } catch (caught) {
        const message = messageFromError(caught, "Video lookup failed.");
        youtubeQuotaExceededRef.current = isYouTubeQuotaIssue(message);
        activateFallbackLoop(
          track,
          "Video lookup is currently unavailable. Showing a 10-second looping AI cover-art visual while Spotify continues.",
        );
        lastHandledTrackRef.current = modeKey;
      } finally {
        switchingTrackRef.current = false;
      }
    },
    [activateFallbackLoop, allowLivePerformances, postControl],
  );

  useEffect(() => {
    void loadStatus();
    const id = window.setInterval(() => {
      void loadStatus();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [loadStatus]);

  useEffect(() => {
    if (!status?.currentlyPlaying) {
      setPlaybackClock((current) => ({
        ...current,
        trackKey: null,
        progressMs: 0,
        capturedAt: Date.now(),
        isPlaying: false,
      }));
      return;
    }

    setPlaybackClock({
      trackKey: buildTrackKey(status.currentlyPlaying),
      progressMs: status.progressMs ?? 0,
      capturedAt: Date.now(),
      isPlaying: status.isPlaying,
    });
  }, [status?.currentlyPlaying, status?.isPlaying, status?.progressMs]);

  useEffect(() => {
    if (!fallbackLoop || !timedLyrics?.lines.length) {
      return;
    }

    const intervalId = window.setInterval(() => {
      setClockNow(Date.now());
    }, 250);

    return () => window.clearInterval(intervalId);
  }, [fallbackLoop, timedLyrics?.lines.length]);

  useEffect(() => {
    if (!status) {
      return;
    }

    const queue = Array.isArray(status.queue) ? status.queue : [];
    const candidates = [status.currentlyPlaying, ...queue].filter(
      (track): track is PlaybackTrack => !!track && track.type === "track",
    );

    const payload = candidates
      .slice(0, 6)
      .map((track) => ({
        key: buildLookupCacheKey(track, allowLivePerformances),
        track: track.name,
        artist: Array.isArray(track.artists) ? (track.artists[0] ?? "") : "",
        album: track.album ?? "",
      }))
      .filter((item) => {
        if (prefetchedVideosRef.current[item.key]) {
          return false;
        }
        if (prefetchInFlightRef.current.has(item.key)) {
          return false;
        }
        prefetchInFlightRef.current.add(item.key);
        return true;
      });

    if (payload.length === 0) {
      return;
    }

    void fetch("/api/youtube/prefetch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tracks: payload, allowLive: allowLivePerformances }),
      cache: "no-store",
    })
      .then(async (response) => {
        const json = await parseJson(response);
        if (
          !response.ok ||
          typeof json !== "object" ||
          !json ||
          !("results" in json) ||
          !Array.isArray(json.results)
        ) {
          return;
        }
        for (const item of json.results as PrefetchResult[]) {
          if (!item?.key) continue;
          prefetchedVideosRef.current[item.key] = item;
        }
      })
      .finally(() => {
        for (const item of payload) {
          prefetchInFlightRef.current.delete(item.key);
        }
      });
  }, [allowLivePerformances, status]);

  useEffect(() => {
    if (!status?.currentlyPlaying) {
      return;
    }

    const track = status.currentlyPlaying;
    if (track.type !== "track") {
      return;
    }

    const trackKey = buildLookupCacheKey(track, allowLivePerformances);
    if (trackKey === lastHandledTrackRef.current) {
      return;
    }

    void startVideoForTrack(track);
  }, [allowLivePerformances, startVideoForTrack, status?.currentlyPlaying]);

  useEffect(() => {
    if (!videoId) {
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // Ignore teardown errors from stale iframe instances.
        }
        playerRef.current = null;
      }
      return;
    }

    let cancelled = false;

    void ensureYouTubeApi()
      .then(() => {
        if (
          cancelled ||
          !playerContainerRef.current ||
          !window.YT ||
          !window.YT.Player
        ) {
          return;
        }

        if (playerRef.current) {
          try {
            playerRef.current.destroy();
          } catch {
            // Ignore teardown errors from stale iframe instances.
          }
          playerRef.current = null;
        }
        try {
          playerRef.current = new window.YT.Player(playerContainerRef.current, {
            videoId,
            playerVars: {
              autoplay: 1,
              controls: 1,
              rel: 0,
              modestbranding: 1,
            },
            events: {
              onReady: (event) => {
                event.target.playVideo();
              },
              onStateChange: (event) => {
                if (window.YT && event.data === window.YT.PlayerState.ENDED) {
                  void handleVideoEnd();
                }
              },
              onError: () => {
                const track = activeMediaTrackRef.current;
                setVideoId(null);
                setVideoLabel(null);
                if (track) {
                  activateFallbackLoop(
                    track,
                    "This YouTube video is blocked from embedding. Switched to AI cover loop and resumed Spotify audio.",
                  );
                  void postControl("/api/spotify/play", "PUT").catch(() => {
                    setNotice(
                      "Video was blocked. If Spotify audio did not resume automatically, press play in Spotify.",
                    );
                  });
                } else {
                  setError("This YouTube video is blocked from embedding.");
                }
              },
            },
          });
        } catch {
          setError("YouTube player failed to initialize.");
        }
      })
      .catch(() => {
        setError("Failed to load YouTube player.");
      });

    return () => {
      cancelled = true;
    };
  }, [activateFallbackLoop, ensureYouTubeApi, handleVideoEnd, postControl, videoId]);

  const queueSafe = useMemo(
    () => (Array.isArray(status?.queue) ? status.queue.slice(0, 5) : []),
    [status?.queue],
  );
  const activeFallbackEffect =
    fallbackEffectOrder[fallbackEffectIndex] ?? FALLBACK_EFFECTS[0];
  const currentPlaybackMs = useMemo(() => {
    if (!playbackClock.trackKey) {
      return 0;
    }

    const elapsed = playbackClock.isPlaying
      ? Math.max(0, clockNow - playbackClock.capturedAt)
      : 0;
    return playbackClock.progressMs + elapsed;
  }, [clockNow, playbackClock]);
  const activeLyricIndex = useMemo(() => {
    if (
      !timedLyrics?.lines.length ||
      !playbackClock.trackKey ||
      timedLyrics.trackKey !== playbackClock.trackKey
    ) {
      return -1;
    }

    for (let index = timedLyrics.lines.length - 1; index >= 0; index -= 1) {
      if (currentPlaybackMs >= timedLyrics.lines[index].startMs) {
        return index;
      }
    }

    return -1;
  }, [currentPlaybackMs, playbackClock.trackKey, timedLyrics?.lines, timedLyrics?.trackKey]);
  const visibleLyrics = useMemo(() => {
    if (
      !timedLyrics?.lines.length ||
      !playbackClock.trackKey ||
      timedLyrics.trackKey !== playbackClock.trackKey
    ) {
      return [];
    }

    if (activeLyricIndex < 0) {
      return timedLyrics.lines.slice(0, 4).map((line, index) => ({
        ...line,
        relativeIndex: index,
      }));
    }

    const startIndex = Math.max(0, activeLyricIndex - 2);
    const endIndex = Math.min(timedLyrics.lines.length, activeLyricIndex + 3);
    return timedLyrics.lines.slice(startIndex, endIndex).map((line, index) => ({
      ...line,
      relativeIndex: startIndex + index - activeLyricIndex,
    }));
  }, [activeLyricIndex, playbackClock.trackKey, timedLyrics?.lines, timedLyrics?.trackKey]);

  return (
    <div
      className={`app-shell theme-${theme} palette-${palette} min-h-screen p-6 sm:p-10`}
    >
      <div className="app-shell-frame mx-auto flex w-full max-w-7xl gap-6">
        <aside className="app-sidebar hidden shrink-0 space-y-4 lg:block">
          <div className="app-aside-note app-sponsor-note rounded-2xl p-4">
            <p className="text-[10px] uppercase tracking-[0.2em] text-[var(--color-kicker)]">
              Sponsored
            </p>
            <p className="mt-2 text-sm text-[var(--color-muted)]">
              Support this free music app by checking out these partner promos.
            </p>
          </div>
          {SIDE_ADS.map((ad) => (
            <a
              key={ad.title}
              className="app-ad-card app-sidebar-card block rounded-2xl p-4 transition"
              href={ad.href}
              rel="noopener noreferrer"
              target="_blank"
            >
              <p className="text-sm font-semibold text-[var(--color-emphasis)]">{ad.title}</p>
              <p className="mt-2 text-xs text-[var(--color-muted)]">{ad.description}</p>
              <p className="mt-3 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-kicker)]">
                {ad.cta}
              </p>
            </a>
          ))}
        </aside>

        <main className="app-main-panel app-main-content w-full rounded-3xl p-6 sm:p-10">
          <header className="app-hero mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="app-hero-copy">
              <p className="app-kicker text-xs uppercase tracking-[0.25em] text-[var(--color-kicker)]">
                Spotify x YouTube Sync
              </p>
              <h1 className="app-title text-3xl font-semibold leading-tight text-[var(--color-heading)] sm:text-4xl">
                Music Video Queue Companion
              </h1>
              <p className="app-subcopy mt-2 max-w-2xl text-sm text-[var(--color-muted)]">
                Connect your Spotify account, read what is playing and what is next
                in queue, then auto-play a matching music video. If no video is
                found, the app plays an AI-styled 10-second looping cover-art
                visual while Spotify continues uninterrupted.
              </p>
            </div>
            <div className="app-toolbar relative flex flex-wrap gap-2" ref={settingsPanelRef}>
              {!connected ? (
                <a className="btn-primary" href="/api/auth/spotify/login">
                  Connect Spotify
                </a>
              ) : (
                <>
                  <button className="btn-secondary" onClick={() => void loadStatus()}>
                    Refresh
                  </button>
                  <button
                    aria-expanded={settingsOpen}
                    aria-haspopup="dialog"
                    className="btn-secondary"
                    onClick={() => setSettingsOpen((open) => !open)}
                    type="button"
                  >
                    Settings
                  </button>
                </>
              )}
              {settingsOpen ? (
                <div className="settings-panel">
                  <div className="settings-section">
                    <p className="settings-label">Theme</p>
                    <div className="settings-option-grid">
                      {THEME_OPTIONS.map((option) => (
                        <button
                          key={option.value}
                          className={`settings-chip ${
                            theme === option.value ? "is-active" : ""
                          }`}
                          onClick={() => setTheme(option.value)}
                          type="button"
                        >
                          <span>{option.label}</span>
                          <small>{option.description}</small>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="settings-section">
                    <p className="settings-label">Colour Palette</p>
                    <div className="settings-option-grid">
                      {PALETTE_OPTIONS.map((option) => (
                        <button
                          key={option.value}
                          className={`settings-chip ${
                            palette === option.value ? "is-active" : ""
                          }`}
                          onClick={() => setPalette(option.value)}
                          type="button"
                        >
                          <span>{option.label}</span>
                          <small>{option.description}</small>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="settings-section">
                    <p className="settings-label">Account</p>
                    <a
                      className="settings-action"
                      href="/api/auth/spotify/logout"
                      onClick={() => setSettingsOpen(false)}
                    >
                      Log out
                    </a>
                  </div>
                </div>
              ) : null}
            </div>
          </header>

          {loading ? (
            <p className="surface-muted rounded-2xl p-4 text-sm">
              Loading Spotify state...
            </p>
          ) : null}

          {error ? (
            <p className="status-banner status-banner-error mb-4 rounded-2xl p-4 text-sm">
              {error}
            </p>
          ) : null}

          {notice ? (
            <p className="status-banner status-banner-notice mb-4 rounded-2xl p-4 text-sm">
              {notice}
            </p>
          ) : null}

          {connected && status ? (
            <section className="space-y-6">
              <article className="card app-stage-card">
                <div className="app-section-heading flex flex-wrap items-center justify-between gap-3">
                  <h2 className="card-title">Main Video Stage</h2>
                  <div className="app-stage-actions flex flex-wrap gap-2">
                    <button
                      className="btn-primary"
                      onClick={() => {
                        const track = status.currentlyPlaying;
                        if (!track) return;
                        void startVideoForTrack(track);
                      }}
                      disabled={!status.currentlyPlaying}
                    >
                      Play Current Video
                    </button>
                    <button
                      className="btn-secondary"
                      onClick={() => void handleSkip()}
                      disabled={!status.currentlyPlaying}
                    >
                      Skip Song
                    </button>
                  </div>
                </div>
                <div className="surface-muted app-toggle-row mt-4 flex items-center justify-between gap-3 rounded-xl p-3">
                  <div>
                    <p className="text-sm font-medium text-[var(--color-heading)]">
                      Allow live performances
                    </p>
                    <p className="text-xs text-[var(--color-muted)]">
                      Toggle whether YouTube lookup can use live/acoustic/concert videos.
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--color-body)]">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--color-accent)]"
                      checked={allowLivePerformances}
                      onChange={(event) => {
                        const enabled = event.target.checked;
                        setAllowLivePerformances(enabled);
                        prefetchedVideosRef.current = {};
                        prefetchInFlightRef.current.clear();
                        youtubeQuotaExceededRef.current = false;
                        lastHandledTrackRef.current = null;
                        setVideoId(null);
                        setVideoLabel(null);
                        setFallbackLoop(null);
                        setTimedLyrics(null);
                      }}
                    />
                    {allowLivePerformances ? "Enabled" : "Disabled"}
                  </label>
                </div>
                <p className="mt-3 text-sm text-[var(--color-muted)]">
                  Auto Sync is always on. When the currently playing Spotify track
                  changes (including skip from your phone), this stage updates
                  automatically. If no YouTube video is found, a 10-second looping
                  AI cover visual is shown while Spotify continues uninterrupted.
                </p>
                {busyMessage ? (
                  <p className="mt-3 text-sm text-[var(--color-emphasis)]">{busyMessage}</p>
                ) : null}

                <div className="app-stage-visual mt-5">
                  {videoId ? (
                    <div className="app-stage-media mx-auto w-full max-w-5xl">
                      <p className="mb-3 text-sm text-[var(--color-muted)]">
                        {videoLabel ?? "YouTube playback"}
                      </p>
                      <div
                        ref={playerContainerRef}
                        className="video-frame app-video-frame aspect-video w-full overflow-hidden rounded-2xl"
                      />
                    </div>
                  ) : fallbackLoop ? (
                    <div className="app-stage-split mx-auto grid w-full max-w-6xl gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(18rem,0.8fr)]">
                      <div className="app-stage-media">
                        <div
                          className={`fallback-stage app-fallback-stage fallback-stage-${activeFallbackEffect}`}
                        >
                          {fallbackLoop.coverUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={fallbackLoop.coverUrl}
                              alt={fallbackLoop.title}
                              className={`fallback-cover fallback-cover-${activeFallbackEffect}`}
                            />
                          ) : (
                            <div className="fallback-cover-placeholder" />
                          )}
                          <div
                            className={`fallback-noise fallback-noise-${activeFallbackEffect}`}
                          />
                          <div
                            className={`fallback-overlay fallback-overlay-${activeFallbackEffect}`}
                          />
                          <div
                            className={`fallback-accent fallback-accent-${activeFallbackEffect}`}
                          />
                          <div className="fallback-content">
                            <p className="text-xs uppercase tracking-[0.22em] text-cyan-200">
                              AI Loop - 10s - {activeFallbackEffect}
                            </p>
                            <p className="mt-2 text-2xl font-semibold">
                              {fallbackLoop.title}
                            </p>
                            <p className="mt-1 text-sm text-slate-200">
                              {fallbackLoop.artistText}
                            </p>
                          </div>
                        </div>
                      </div>
                      <aside
                        className={`lyrics-float-space ${
                          visibleLyrics.length > 0 ? `lyrics-style-${timedLyrics?.style ?? "default"}` : ""
                        }`}
                      >
                        <div className="lyrics-meta">
                          {visibleLyrics.length > 0
                            ? `Synced lyrics via ${timedLyrics?.provider ?? "LRCLIB"}`
                            : "Lyrics Space"}
                        </div>
                        {visibleLyrics.length > 0 ? (
                          <div className="lyrics-stack">
                            {visibleLyrics.map((line) => {
                              const offset = line.relativeIndex;
                              const isCurrent = offset === 0 && activeLyricIndex >= 0;
                              return (
                                <p
                                  key={`${line.startMs}-${line.text}`}
                                  className={`lyrics-line ${
                                    isCurrent ? "is-current" : ""
                                  }`}
                                  style={
                                    {
                                      "--lyric-offset": String(offset),
                                      "--lyric-distance": String(
                                        Math.abs(offset),
                                      ),
                                    } as CSSProperties
                                  }
                                >
                                  {line.text}
                                </p>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="lyrics-empty">
                            <p className="lyrics-empty-title">No synced lyrics found</p>
                            <p className="lyrics-empty-copy">
                              The cover-art motion will keep playing until a video or
                              timed lyric source is available for this track.
                            </p>
                          </div>
                        )}
                      </aside>
                    </div>
                  ) : (
                    <div className="stage-empty app-stage-empty mx-auto w-full max-w-5xl rounded-2xl p-8 text-center">
                      <p className="text-sm text-[var(--color-muted)]">
                        No active visual right now. Start playback on Spotify or
                        use &quot;Play Current Video&quot; to force refresh.
                      </p>
                    </div>
                  )}
                </div>
              </article>

              <section className="app-info-grid grid gap-6 lg:grid-cols-2">
                <article className="card app-info-card">
                  <h2 className="card-title">Now Playing on Spotify</h2>
                  {status.currentlyPlaying ? (
                    <div className="app-now-playing mt-4 flex gap-4">
                      {status.currentlyPlaying.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={status.currentlyPlaying.coverUrl}
                          alt={status.currentlyPlaying.name}
                          className="app-cover-art h-24 w-24 rounded-xl object-cover"
                        />
                      ) : (
                        <div className="app-cover-art h-24 w-24 rounded-xl bg-white/10" />
                      )}
                      <div>
                        <p className="text-lg font-semibold">
                          {status.currentlyPlaying.name}
                        </p>
                        <p className="text-sm text-[var(--color-muted)]">
                          {formatArtists(status.currentlyPlaying)}
                        </p>
                        <p className="mt-2 text-xs text-[var(--color-muted)]">
                          Device: {status.deviceName ?? "No active device"}
                        </p>
                        <p className="text-xs text-[var(--color-muted)]">
                          Playback: {status.isPlaying ? "Playing" : "Paused"}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-4 text-sm text-[var(--color-muted)]">
                      Nothing is currently playing. Start playback on Spotify first.
                    </p>
                  )}
                </article>

                <article className="card app-info-card">
                  <h2 className="card-title">Up Next in Queue</h2>
                  {queueSafe.length > 0 ? (
                    <ol className="app-queue-list mt-4 space-y-3">
                      {queueSafe.map((track, index) => (
                        <li
                          key={`${buildTrackKey(track)}-${index}`}
                          className="queue-item app-queue-item"
                        >
                          <p className="font-medium">{track.name}</p>
                          <p className="text-xs text-[var(--color-muted)]">
                            {formatArtists(track)}
                          </p>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="mt-4 text-sm text-[var(--color-muted)]">
                      Queue is empty or unavailable.
                    </p>
                  )}
                </article>
              </section>
            </section>
          ) : null}

          {!connected && !loading ? (
            <section className="card app-info-card">
              <h2 className="card-title">Setup Required</h2>
              <p className="mt-3 text-sm text-[var(--color-muted)]">
                Connect Spotify first. You also need Spotify Premium with an active
                playback device and a valid YouTube API key configured on the app.
              </p>
            </section>
          ) : null}
        </main>
      </div>
    </div>
  );
}
