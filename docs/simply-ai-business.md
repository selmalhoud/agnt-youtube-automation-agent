# Simply AI Business: private production workshop

**Verified destination:** [Simply AI Business.](https://www.youtube.com/channel/UC5R24X69uTWayunHxkACjrA), channel ID `UC5R24X69uTWayunHxkACjrA`. Select the channel by that ID, not by title. Do not upload sample or incomplete video.

## 1. Open the browser workshop

From your fork, choose the `simply-ai-business/workflow` branch, then **Code → Codespaces → Create codespace on this branch**. Use the smallest standard machine. Before creating it, check [GitHub billing](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces) and make sure usage will stop at your included allowance or a $0 stop-usage budget is in place. If not, do not create it. Codespaces is for on-demand production, not 24/7 hosting. If it stops, the scheduler stops. Files inside that codespace survive a stop/restart, not deletion or retention expiry. Export approved media and retain a private database backup before deleting or letting it expire.

In the browser terminal, run `cp .env.simply.example .env` once on a new workspace, then `npm run workshop:seed` to add the channel profile and 15-video roadmap, then `npm start`. In **Ports**, leave `3456` **Private** and open it. Do not make it public. The dashboard initially runs in setup mode, without making generation or publishing calls. It binds only to loopback. Keep working in this same codespace so the callback URL and SQLite/media paths stay stable.

## 2. Connect the exact channel through Google

1. Sign in to [the exact YouTube Studio dashboard](https://studio.youtube.com/channel/UC5R24X69uTWayunHxkACjrA) with the Google account that can open it. If the dashboard says you do not have permission, change the Google account, not the channel ID.
2. In [Google Cloud Console](https://console.cloud.google.com/), use a project without paid billing for the YouTube APIs. Enable YouTube Data API v3 and YouTube Analytics API. For this single-owner app, use [Google Auth Platform Personal mode](https://support.google.com/cloud/answer/15544987?hl=en) while signed into the account that owns the channel. Create a **Web application** client for the AI-powered app. Personal mode is not subject to External Testing's seven-day expiration. If Personal mode cannot be used and you choose an external app in Testing, add the channel owner's Google account as a test user. Put the exact private port URL plus `/oauth/youtube/callback` in **Authorized redirect URIs**. No wildcard, no manually pasted Google authorization code. Acceptance of a forwarded Codespaces URL must be confirmed in Google and the private port; do not expose the port publicly if the callback fails. A production deployment may need a domain you own.
3. In GitHub [Codespaces secrets](https://github.com/settings/codespaces), add `YOUTUBE_WEB_CLIENT_ID` and `YOUTUBE_WEB_CLIENT_SECRET` for this repo only, and `API_KEY` with a unique random value for local dashboard writes. Set the non-secret `YOUTUBE_REDIRECT_URI` in your private `.env`. Stop and restart the codespace after adding secrets. Never send credentials or tokens in messages, put them in a commit, or put them in unprotected workflow logs.
4. Open the private dashboard and select **Connect intended YouTube channel**. Enter the dashboard key if asked, then complete Google's consent on `accounts.google.com`. Check the permissions and choose the exact channel. The app checks `channels.list(mine=true)` before keeping the credentials. Restart the dashboard after it reports a match. The local refresh token is stored in the private codespace in an ignored file with owner-only file permissions. A managed deployment can alternatively inject `YOUTUBE_REFRESH_TOKEN` and `YOUTUBE_GRANTED_SCOPES` through its secret manager. Do not export the token in a workspace bundle or a backup you share. Testing-mode Google refresh tokens can expire after seven days; repeat consent when needed. The official Studio remains the launch fallback if the API authorization is not ready. In the pinned channel workflow, API uploads stay private: after packaging, check playback and YouTube’s Checks tab in Studio, then choose Public or set YouTube’s own schedule there. Do not treat an upload as published until Studio confirms it.

## 3. Produce and review

For generated drafts, set a Gemini API key in Codespaces secrets from a **billing-disabled project**. The [`gemini-free` mode](https://ai.google.dev/gemini-api/docs/pricing?hl=en) pins text and speech models with advertised free tiers, turns off external image and video generation, and won't fall back to a paid provider. An API key does not prove billing is disabled. Availability, data use terms and free quota vary; use only synthetic/redacted demonstration data and stop rather than enabling billing when a limit is hit. Build real screen demos in the browser and provide original or licensed assets; generated slides alone aren't proof of a real workflow.

The repository's baseline generated caption timing is estimated; do not treat the captions as synced without listening against the exported video. Validate facts from current official sources, media rights, a full playback, wording and sync, thumbnail legibility and metadata before approving. Keep `PUBLISH_ENABLED=false` and `AUTOMATION_ENABLED=false` until the exact OAuth channel is verified and real uploads have been tested with explicit authorization. SQLite, checkpoints, queue and in-process cron are useful while the service runs, but GitHub Actions are short jobs, not persistent compute or disk. A later always-on worker must use separate persistent storage, protected ingress and a bounded cost plan.

## 4. What CI proves

The existing CI workflow now runs on the separate workflow branch as well as master, uses a standard hosted runner, and checks a clean install, lint, tests, and high/critical production advisories. Tests use fixtures instead of account credentials. CI success does not prove a live upload, a connected provider or a deployed service.

Official references: [Google web-app OAuth](https://developers.google.com/youtube/data/guides/auth/server-side-web-apps), [channel validation](https://developers.google.com/youtube/v3/docs/channels/list), [Google token expiry](https://developers.google.com/identity/protocols/oauth2), [private port forwarding](https://docs.github.com/en/codespaces/developing-in-a-codespace/forwarding-ports-in-your-codespace), [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

## 5. Check a finished package offline

Place the MP4, thumbnail, SubRip captions and plain-text or Markdown narration script in the same private folder. Save a `manifest.json` in that folder:

```json
{
  "files": {
    "video": "final.mp4",
    "thumbnail": "thumbnail.jpg",
    "captions": "captions.srt",
    "script": "narration.txt"
  },
  "youtube": {
    "title": "Your finished title",
    "description": "Your reviewed description and links.",
    "tags": ["small business", "automation", "tutorial"]
  },
  "sources": [{ "title": "Official documentation", "url": "https://developers.google.com/youtube" }]
}
```

Run `npm run review:check -- path/to/manifest.json --launch` for the first video (omit `--launch` for videos with other specifications). It decodes both streams, checks dimensions, caption timing bounds and file checksums. It doesn't listen for wording or verify the sources, claims, rights, on-screen action or thumbnail design; those need review. It never uploads or reads account credentials. Do not commit the media to this public fork.

## 6. Reach analytics (no guesses)

Views, watch time, average view duration, subscribers and retention use authorized YouTube analytics. Thumbnail impressions and CTR come from the separate [YouTube Reporting API Reach Basic report](https://developers.google.com/youtube/reporting/v1/reports/channel_reports#reach-basic), not the Analytics query used for views. Until the authorized report exists and is imported, the dashboard treats reach as unavailable. Pull the official `channel_reach_basic_a1` report, retain the creation timestamp from its report metadata, then run `npm run analytics:reach -- private-report.csv REPORT_CREATION_TIMESTAMP`. Import only into the private workspace, never the public repo. Automated fetching and checking private provider data still need a live deployment and consent.
