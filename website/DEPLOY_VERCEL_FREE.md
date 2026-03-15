# Vercel Free (Hobby) Deployment

Use this workflow to keep deployment predictable and no-spend.

## 1. One-time setup

```powershell
cd "C:\Users\Olibe\OneDrive\Documents\codex-stuff\web apps\website"
vercel login
```

## 2. Deploy safely

```powershell
npm run deploy:free
```

Before first deploy, add required env vars in Vercel:
- `APP_BASE_URL`
- `SPOTIFY_CLIENT_ID`
- `SPOTIFY_CLIENT_SECRET`
- `YOUTUBE_API_KEY`
- `SESSION_SECRET`

Optional for lower quota usage / data seeding:
- `VIDEO_DATASET_FILE` (default `./data/video-dataset.json`)
- `VIDEO_MATCH_CACHE_FILE` (default `./.cache/video-match-cache.json`)
- `YOUTUBE_SEARCH_MIN_SCORE` (default `42`)

This command:
- checks Vercel CLI auth
- runs `npm run lint`
- runs `npm run build`
- links the local folder to a Vercel project (first run)
- deploys production with `vercel deploy --prod --yes`

## 3. Useful options

If linking fails because the project name already exists:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-vercel-free.ps1 -ProjectName "website-olibe"
```

If your account has multiple scopes:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-vercel-free.ps1 -Scope "your-scope-slug"
```

## 4. Keep it on free-tier behavior

- Keep the app simple while learning (no heavy API routes/background jobs).
- Avoid large media uploads in repo/history.
- Use static content where possible.
- Keep build checks green before every deploy.
- Monitor usage in Vercel dashboard after each release.

## 5. Notes

- Vercel Hobby has usage and feature limits.
- Hobby is intended for personal/non-commercial use.
