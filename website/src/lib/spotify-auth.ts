import crypto from "node:crypto";
import { cookies } from "next/headers";

const SESSION_COOKIE = "spotify_session";
const OAUTH_STATE_COOKIE = "spotify_oauth_state";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export type SpotifySession = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scope: string;
  tokenType: string;
};

type CookieStore = Awaited<ReturnType<typeof cookies>>;

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET ?? process.env.SPOTIFY_CLIENT_SECRET;
  if (!secret) {
    throw new Error(
      "Missing SESSION_SECRET or SPOTIFY_CLIENT_SECRET for session signing.",
    );
  }

  return secret;
}

function sign(input: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(input)
    .digest("base64url");
}

function encodeSession(session: SpotifySession): string {
  const payload = Buffer.from(JSON.stringify(session), "utf8").toString(
    "base64url",
  );
  const signature = sign(payload);
  return `${payload}.${signature}`;
}

function decodeSession(raw: string | undefined): SpotifySession | null {
  if (!raw) {
    return null;
  }

  const parts = raw.split(".");
  if (parts.length !== 2) {
    return null;
  }

  const [payload, signature] = parts;
  const expected = sign(payload);
  const a = Buffer.from(signature, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as SpotifySession;
    if (
      !parsed.accessToken ||
      !parsed.refreshToken ||
      !parsed.expiresAt ||
      !parsed.scope ||
      !parsed.tokenType
    ) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export async function getSpotifySession(): Promise<{
  store: CookieStore;
  session: SpotifySession | null;
}> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  return { store, session: decodeSession(raw) };
}

export async function setSpotifySession(session: SpotifySession): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, encodeSession(session), cookieOptions(SESSION_MAX_AGE_SECONDS));
}

export async function clearSpotifySession(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export async function setOAuthState(state: string): Promise<void> {
  const store = await cookies();
  store.set(OAUTH_STATE_COOKIE, state, cookieOptions(60 * 10));
}

export async function consumeOAuthState(expected: string): Promise<boolean> {
  const store = await cookies();
  const current = store.get(OAUTH_STATE_COOKIE)?.value;
  store.delete(OAUTH_STATE_COOKIE);
  return !!current && current === expected;
}

