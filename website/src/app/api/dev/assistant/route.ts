import { NextResponse } from "next/server";

import { requireSpotifySession } from "@/lib/spotify-session-server";

type DevConsoleMessage = {
  role: "user" | "assistant";
  content: string;
};

type DevConsoleContext = {
  theme?: string;
  palette?: string;
  currentTrack?: string | null;
  currentArtist?: string | null;
  currentAlbum?: string | null;
  playbackState?: string | null;
};

type OpenAIResponse = {
  output_text?: string;
  output?: Array<{
    content?: Array<{
      type?: string;
      text?: string;
    }>;
  }>;
};

function getEnvValue(name: string): string | null {
  const raw = process.env[name]?.trim();
  if (!raw) {
    return null;
  }

  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    const unwrapped = raw.slice(1, -1).trim();
    return unwrapped || null;
  }

  return raw;
}

function extractOutputText(response: OpenAIResponse): string {
  if (response.output_text?.trim()) {
    return response.output_text.trim();
  }

  const parts =
    response.output
      ?.flatMap((item) => item.content ?? [])
      .map((content) => content.text?.trim() ?? "")
      .filter(Boolean) ?? [];

  return parts.join("\n\n").trim();
}

function buildSystemPrompt(context: DevConsoleContext): string {
  return [
    "You are a concise developer console assistant embedded inside a Spotify and YouTube sync web app.",
    "Focus on actionable debugging and implementation guidance for the current site.",
    "Do not claim to have changed code or deployed anything from this console.",
    "If a request would require editing the repository or changing deployment settings, say so plainly and suggest the exact next step.",
    `Theme: ${context.theme ?? "unknown"}.`,
    `Palette: ${context.palette ?? "unknown"}.`,
    `Current track: ${context.currentTrack ?? "none"}.`,
    `Current artist: ${context.currentArtist ?? "none"}.`,
    `Current album: ${context.currentAlbum ?? "none"}.`,
    `Playback state: ${context.playbackState ?? "unknown"}.`,
  ].join(" ");
}

export async function POST(request: Request) {
  const auth = await requireSpotifySession();
  if (!auth.ok) {
    return auth.response;
  }

  const apiKey = getEnvValue("OPENAI_API_KEY");
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "Missing OPENAI_API_KEY on the server. Add it to Vercel to use the developer console.",
      },
      { status: 503 },
    );
  }

  const requiredPassword = getEnvValue("DEV_CONSOLE_PASSWORD");
  const providedPassword = request.headers.get("x-dev-console-password")?.trim() ?? "";
  if (requiredPassword && providedPassword !== requiredPassword) {
    return NextResponse.json(
      { error: "Developer access code is missing or invalid." },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const messages = Array.isArray((body as { messages?: unknown[] }).messages)
    ? ((body as { messages?: DevConsoleMessage[] }).messages ?? [])
    : [];
  const context = ((body as { context?: DevConsoleContext }).context ?? {}) as DevConsoleContext;

  const sanitizedMessages = messages
    .filter(
      (message): message is DevConsoleMessage =>
        !!message &&
        (message.role === "user" || message.role === "assistant") &&
        typeof message.content === "string" &&
        message.content.trim().length > 0,
    )
    .slice(-10);

  if (sanitizedMessages.length === 0) {
    return NextResponse.json(
      { error: "Developer console requires at least one message." },
      { status: 400 },
    );
  }

  const model = getEnvValue("OPENAI_MODEL") ?? "gpt-5-mini";
  const input = [
    {
      role: "system",
      content: [{ type: "input_text", text: buildSystemPrompt(context) }],
    },
    ...sanitizedMessages.map((message) => ({
      role: message.role,
      content: [{ type: "input_text", text: message.content.trim() }],
    })),
  ];

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      input,
      max_output_tokens: 600,
      reasoning: { effort: "minimal" },
    }),
    cache: "no-store",
  });

  if (!response.ok) {
    const errorText = await response.text();
    return NextResponse.json(
      { error: errorText || "Developer console request failed." },
      { status: response.status },
    );
  }

  const json = (await response.json()) as OpenAIResponse;
  const reply = extractOutputText(json);
  if (!reply) {
    return NextResponse.json(
      { error: "Developer console returned an empty response." },
      { status: 502 },
    );
  }

  return NextResponse.json({ reply });
}
