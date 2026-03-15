import type { SpotifySession } from "./spotify-auth";

const SPOTIFY_ACCOUNTS_BASE = "https://accounts.spotify.com";
const SPOTIFY_API_BASE = "https://api.spotify.com/v1";

export const SPOTIFY_SCOPES = [
  "user-read-currently-playing",
  "user-read-playback-state",
  "user-modify-playback-state",
].join(" ");

type TokenResponse = {
  access_token: string;
  token_type: string;
  scope: string;
  expires_in: number;
  refresh_token?: string;
};

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function basicAuthHeader(): string {
  const clientId = required("SPOTIFY_CLIENT_ID");
  const clientSecret = required("SPOTIFY_CLIENT_SECRET");
  const encoded = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  return `Basic ${encoded}`;
}

async function readTokenResponse(response: Response): Promise<TokenResponse> {
  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `Spotify token request failed (${response.status}): ${body || "No body"}`,
    );
  }

  return (await response.json()) as TokenResponse;
}

export function buildSpotifyAuthUrl(params: {
  state: string;
  redirectUri: string;
}): string {
  const clientId = required("SPOTIFY_CLIENT_ID");
  const search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    scope: SPOTIFY_SCOPES,
    redirect_uri: params.redirectUri,
    state: params.state,
    show_dialog: "false",
  });

  return `${SPOTIFY_ACCOUNTS_BASE}/authorize?${search.toString()}`;
}

export async function exchangeCodeForSession(params: {
  code: string;
  redirectUri: string;
}): Promise<SpotifySession> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
  });

  const response = await fetch(`${SPOTIFY_ACCOUNTS_BASE}/api/token`, {
    method: "POST",
    headers: {
      Authorization: basicAuthHeader(),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    cache: "no-store",
  });

  const token = await readTokenResponse(response);
  if (!token.refresh_token) {
    throw new Error("Spotify did not return a refresh token.");
  }

  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    tokenType: token.token_type,
    scope: token.scope,
    expiresAt: Date.now() + token.expires_in * 1000,
  };
}

export async function refreshSession(
  session: SpotifySession,
): Promise<SpotifySession> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: session.refreshToken,
  });

  const response = await fetch(`${SPOTIFY_ACCOUNTS_BASE}/api/token`, {
    method: "POST",
    headers: {
      Authorization: basicAuthHeader(),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    cache: "no-store",
  });

  const token = await readTokenResponse(response);
  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? session.refreshToken,
    tokenType: token.token_type,
    scope: token.scope,
    expiresAt: Date.now() + token.expires_in * 1000,
  };
}

export function needsRefresh(session: SpotifySession): boolean {
  return Date.now() >= session.expiresAt - 60_000;
}

export async function spotifyApiRequest(
  path: string,
  accessToken: string,
  init?: RequestInit,
): Promise<Response> {
  return fetch(`${SPOTIFY_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
}

export type PlaybackTrack = {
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

export function mapPlaybackItem(item: unknown): PlaybackTrack | null {
  if (!item || typeof item !== "object") {
    return null;
  }

  const raw = item as {
    id?: string;
    name?: string;
    type?: string;
    uri?: string;
    external_urls?: { spotify?: string };
    duration_ms?: number;
    artists?: Array<{ id?: string; name?: string }>;
    album?: {
      name?: string;
      images?: Array<{ url?: string }>;
    };
    show?: { name?: string };
  };

  const type = raw.type ?? "unknown";
  const artists =
    type === "track"
      ? (raw.artists ?? [])
          .map((artist) => artist.name)
          .filter((name): name is string => !!name)
      : raw.show?.name
        ? [raw.show.name]
        : [];
  const artistIds =
    type === "track"
      ? (raw.artists ?? [])
          .map((artist) => artist.id)
          .filter((id): id is string => !!id)
      : [];

  return {
    id: raw.id ?? null,
    name: raw.name ?? "Unknown title",
    artists,
    artistIds,
    album: raw.album?.name ?? null,
    coverUrl: raw.album?.images?.[0]?.url ?? null,
    durationMs: raw.duration_ms ?? null,
    uri: raw.uri ?? null,
    externalUrl: raw.external_urls?.spotify ?? null,
    type,
  };
}
