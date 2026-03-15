#!/usr/bin/env node
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";

import { chromium } from "playwright";

const HOST = "127.0.0.1";
const PORT = 3100;
const BASE_URL = `http://${HOST}:${PORT}`;
const SESSION_SECRET = "qa-local-session-secret";

function sessionCookieValue() {
  const session = {
    accessToken: "qa-access-token",
    refreshToken: "qa-refresh-token",
    expiresAt: Date.now() + 60 * 60 * 1000,
    scope: "user-read-currently-playing user-read-playback-state user-modify-playback-state",
    tokenType: "Bearer",
  };

  const payload = Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${BASE_URL}/api/auth/spotify/login`, {
        redirect: "manual",
      });
      if (response.status >= 300) {
        return;
      }
    } catch {
      // Retry until server is up.
    }
    await delay(500);
  }
  throw new Error("Timed out waiting for local Next.js server.");
}

function spawnDevServer() {
  const isWindows = process.platform === "win32";
  return spawn(
    isWindows ? process.env.ComSpec ?? "cmd.exe" : "npm",
    isWindows
      ? ["/d", "/s", "/c", `npm run dev -- --hostname ${HOST} --port ${PORT}`]
      : ["run", "dev", "--", "--hostname", HOST, "--port", String(PORT)],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        SESSION_SECRET,
        SPOTIFY_CLIENT_ID: "qa-client-id",
        SPOTIFY_CLIENT_SECRET: "qa-client-secret",
        YOUTUBE_API_KEY: "qa-youtube-key",
        APP_BASE_URL: BASE_URL,
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );
}

function attachServerLogs(child) {
  child.stdout.on("data", (chunk) => {
    process.stdout.write(`[dev] ${chunk}`);
  });
  child.stderr.on("data", (chunk) => {
    process.stderr.write(`[dev:err] ${chunk}`);
  });
}

function trackKey(track) {
  return track.id ?? `${track.name}:${track.artists.join("|")}`;
}

async function runAudit() {
  const tracks = [
    {
      id: "track-1",
      name: "Velocity",
      artists: ["Neon Pilot"],
      album: "Night Drive",
      coverUrl:
        "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=640&q=80",
      durationMs: 185000,
      uri: "spotify:track:track-1",
      externalUrl: null,
      type: "track",
    },
    {
      id: "track-2",
      name: "Static Cover Song",
      artists: ["Topic Artist"],
      album: "Cover Pack",
      coverUrl:
        "https://images.unsplash.com/photo-1511379938547-c1f69419868d?w=640&q=80",
      durationMs: 204000,
      uri: "spotify:track:track-2",
      externalUrl: null,
      type: "track",
    },
    {
      id: "track-3",
      name: "Sunset Pulse",
      artists: ["Arc Lights"],
      album: "Pulse",
      coverUrl:
        "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=640&q=80",
      durationMs: 196000,
      uri: "spotify:track:track-3",
      externalUrl: null,
      type: "track",
    },
  ];

  const prefetchMap = new Map([
    [trackKey(tracks[0]), { videoId: "video-valid-1", title: "Velocity (Official Music Video)", reason: null }],
    [trackKey(tracks[1]), { videoId: null, title: null, reason: "Static/blocked media fallback." }],
    [trackKey(tracks[2]), { videoId: "video-valid-3", title: "Sunset Pulse (Official Music Video)", reason: null }],
  ]);

  let currentIndex = 0;
  const commandCalls = [];
  const pageErrors = [];
  const consoleErrors = [];

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  await context.addCookies([
    {
      name: "spotify_session",
      value: sessionCookieValue(),
      domain: HOST,
      path: "/",
      httpOnly: true,
      secure: false,
      sameSite: "Lax",
    },
  ]);

  const page = await context.newPage();
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });

  await page.route("**/api/spotify/status", async (route) => {
    const now = tracks[currentIndex];
    const queue = tracks
      .filter((_, idx) => idx !== currentIndex)
      .slice(0, 5);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        connected: true,
        hasActiveDevice: true,
        isPlaying: true,
        deviceName: "QA Device",
        deviceId: "qa-device-id",
        currentlyPlaying: now,
        queue,
      }),
    });
  });

  await page.route("**/api/youtube/prefetch", async (route) => {
    const post = route.request().postDataJSON();
    const payload = Array.isArray(post?.tracks) ? post.tracks : [];
    const results = payload.map((item) => {
      const hit = prefetchMap.get(item.key) ?? {
        videoId: null,
        title: null,
        reason: "No result",
      };
      return {
        key: item.key,
        videoId: hit.videoId,
        title: hit.title,
        channelTitle: hit.videoId ? "QA Channel" : null,
        reason: hit.reason,
      };
    });

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ results }),
    });
  });

  await page.route("**/api/youtube/video**", async (route) => {
    const url = new URL(route.request().url());
    const track = url.searchParams.get("track") ?? "";
    const hit = tracks.find((item) => item.name === track);
    const key = hit ? trackKey(hit) : "";
    const mapped = prefetchMap.get(key);

    if (!mapped || !mapped.videoId) {
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: "No embeddable video found." }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        videoId: mapped.videoId,
        title: mapped.title,
        channelTitle: "QA Channel",
        reason: null,
      }),
    });
  });

  await page.route("**/api/spotify/pause", async (route) => {
    commandCalls.push("pause");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true }),
    });
  });

  await page.route("**/api/spotify/play", async (route) => {
    commandCalls.push("play");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true }),
    });
  });

  await page.route("**/api/spotify/next", async (route) => {
    commandCalls.push("next");
    currentIndex = (currentIndex + 1) % tracks.length;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true }),
    });
  });

  await page.route("https://www.youtube.com/iframe_api", async (route) => {
    const body = `
      window.YT = {
        PlayerState: { ENDED: 0 },
        Player: function (_element, config) {
          this.destroy = function () {};
          setTimeout(function () {
            if (config && config.events && config.events.onReady) {
              config.events.onReady({ target: { playVideo: function () {} } });
            }
          }, 0);
        }
      };
      if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady();
    `;

    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body,
    });
  });

  await page.goto(`${BASE_URL}/app`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Music Video Queue Companion" }).waitFor();

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Editorial Ember" }).click();
  await page.getByRole("button", { name: "Light" }).click();

  const links = await page.$$eval("a[href]", (nodes) =>
    nodes.map((node) => ({
      text: node.textContent?.trim() ?? "",
      href: node.getAttribute("href") ?? "",
      target: node.getAttribute("target") ?? "",
    })),
  );
  assert(links.length >= 4, "Expected at least 4 links on page.");
  assert(
    links.some((link) => link.href === "/api/auth/spotify/logout"),
    "Expected settings menu to expose the logout link.",
  );
  for (const link of links) {
    assert(link.href.length > 0, `Found empty href for link text "${link.text}".`);
    if (!link.href.startsWith("/")) {
      assert(
        link.href.startsWith("http://") || link.href.startsWith("https://"),
        `External href must be absolute URL: ${link.href}`,
      );
    }
  }
  await page.getByRole("button", { name: "Settings" }).click();

  await page.getByRole("button", { name: "Play Current Video" }).click();
  await delay(600);
  await page.getByRole("button", { name: "Skip Song" }).click();
  await delay(800);
  await page.getByRole("button", { name: "Refresh" }).click();
  await delay(800);

  const noticeText = await page
    .locator("p")
    .filter({ hasText: "AI cover" })
    .first()
    .textContent();
  assert(
    noticeText && noticeText.toLowerCase().includes("ai"),
    "Expected AI fallback notice after skipping to non-video track.",
  );

  assert(
    commandCalls.includes("next"),
    "Expected at least one Spotify next command from Skip Song.",
  );

  assert.equal(
    pageErrors.length,
    0,
    `Page runtime errors detected: ${pageErrors.join(" | ")}`,
  );
  assert.equal(
    consoleErrors.length,
    0,
    `Console errors detected: ${consoleErrors.join(" | ")}`,
  );

  await browser.close();
}

async function main() {
  const server = spawnDevServer();
  attachServerLogs(server);

  try {
    await waitForServer();
    await runAudit();
    console.log("\nQA agent check passed: buttons and links are functioning in mocked auth mode.");
  } finally {
    if (!server.killed) {
      if (process.platform === "win32" && server.pid) {
        spawn(process.env.ComSpec ?? "cmd.exe", [
          "/d",
          "/s",
          "/c",
          `taskkill /PID ${server.pid} /T /F`,
        ]);
      } else {
        server.kill("SIGTERM");
      }
      await Promise.race([once(server, "exit"), delay(5000)]);
    }
  }
}

main().catch((error) => {
  console.error("\nQA agent check failed:", error);
  process.exit(1);
});
