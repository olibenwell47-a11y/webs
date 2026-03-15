# Spotify Video Queue Sync

Web app that:
- exposes a public homepage, about page, privacy policy, and terms page
- connects to your Spotify account via OAuth
- reads now-playing and queue
- resolves a YouTube music video for the current song with quota-aware priority logic
- pauses Spotify while the video plays
- skips Spotify to the next track when the video ends
- gates the app behind Spotify login and remembers returning users with signed cookies

Public/app split:
- `/` is the public marketing surface
- `/app` is the authenticated Spotify + YouTube sync experience
- ads are reserved for public pages only and remain disabled until visitor consent is granted

Video resolution priority (to reduce YouTube quota):
1. Local cache (`src/lib/video-match-cache.ts`)
2. Local dataset (`data/video-dataset.json`)
3. Metadata sources (`TheAudioDB`, `MusicBrainz`)
4. YouTube fallback search with scoring (`src/lib/youtube-search-fallback.ts`)

## Requirements

- Spotify Premium account with active playback on at least one device
- Spotify Developer app credentials
- YouTube Data API v3 key

## 1) Spotify app setup

1. Go to Spotify Developer Dashboard and create an app.
2. Copy `Client ID` and `Client Secret`.
3. In app settings, add redirect URIs:
   - `http://localhost:3000/api/auth/spotify/callback`
   - `https://website-delta-wheat-21.vercel.app/api/auth/spotify/callback`
4. Save.

## 2) YouTube API setup

1. Create a Google Cloud project.
2. Enable `YouTube Data API v3`.
3. Create an API key.

## 3) Environment variables

Copy `.env.example` to `.env.local` and fill values:

```bash
APP_BASE_URL=http://localhost:3000
SPOTIFY_CLIENT_ID=...
SPOTIFY_CLIENT_SECRET=...
YOUTUBE_API_KEY=...
SESSION_SECRET=...
VIDEO_DATASET_FILE=./data/video-dataset.json
VIDEO_MATCH_CACHE_FILE=./.cache/video-match-cache.json
YOUTUBE_VIDEO_CATALOG_FILE=./.cache/youtube-video-catalog.json
YOUTUBE_SEARCH_MIN_SCORE=42
NEXT_PUBLIC_ADSENSE_CLIENT_ID=
ENABLE_SYNC_APP_PUBLIC_ACCESS=false
ENABLE_YOUTUBE_SEARCH_FALLBACK=false
```

For Vercel, add the same variables in Project Settings -> Environment Variables.
Set `APP_BASE_URL` to your deployed domain.

Notes:
- `VIDEO_DATASET_FILE` is optional; default is `data/video-dataset.json`.
- `VIDEO_MATCH_CACHE_FILE` is optional; file persistence works locally and on writable runtimes.
- `YOUTUBE_VIDEO_CATALOG_FILE` is optional; it stores `videos.list` title/channel/tag metadata for reuse before any fallback search.
- `NEXT_PUBLIC_ADSENSE_CLIENT_ID` is optional; when unset, public ad slots stay in placeholder mode.
- `ENABLE_SYNC_APP_PUBLIC_ACCESS` defaults to off in production. Set it to `true` only if you intentionally want `/app` available on a deployed environment.
- `ENABLE_YOUTUBE_SEARCH_FALLBACK` defaults to off. Set it to `true` only if you intentionally want `search.list` fallback enabled again.
- On Vercel read-only filesystems, in-memory cache still works, and you can swap to KV/Redis via `setVideoMatchStore(...)` in `src/lib/video-match-cache.ts`.

## 4) Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000` for the public site, or `http://localhost:3000/app` for the authenticated sync experience. In local development the app route remains available; in production it stays disabled unless `ENABLE_SYNC_APP_PUBLIC_ACCESS=true`.

## Dataset format

`data/video-dataset.json`

```json
[
  {
    "artist": "Coldplay",
    "track": "Yellow",
    "youtubeVideoId": "yKNxeF4KMsY",
    "source": "seed-manual",
    "confidence": 0.99
  }
]
```

A sample file is included at `data/video-dataset.sample.json`.

## 5) Deploy (Vercel Hobby)

See [DEPLOY_VERCEL_FREE.md](./DEPLOY_VERCEL_FREE.md).

Quick command:

```powershell
npm run deploy:free
```

## Notes

- Browser autoplay policies require a user interaction before unmuted video auto-play works reliably.
- Spotify queue endpoints/control commands can fail when no active playback device is selected.
- Successful video matches are cached with long TTL; failed lookups are cached with shorter TTL.
- `search.list` is now an explicit opt-in fallback. The app first reuses exact track cache entries, local dataset rows, external metadata sources, and the persisted known-video catalog built from prior `videos.list` metadata.
