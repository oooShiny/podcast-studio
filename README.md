# Podcast Studio

A minimal, browser-based podcast recording platform. No installs required — guests join via a link in their browser.

## What it does

- **WebRTC mesh** connects up to 4–5 participants with real-time audio/video
- **Local recording** captures each person's microphone directly in the browser (full quality, not compressed WebRTC audio)
- **Multi-track workflow** — each participant's track auto-uploads to the server as they record (a local download is always available too); the host reviews and manages sessions from `/settings`
- **Live audio meters** and speaking indicators
- **Camera support** (optional) so you can see each other while recording
- **Chat, soundboard, and screenshots** alongside the recording session
- **Prep Notes** (`/prep`) — a separate prep workspace for building episodes ahead of recording: upload source files (video, audio, images, PDFs) or bookmark URLs, scrub video and drop in timestamps/screenshots, OCR text from images, and write up two collaborative docs per episode (Shared Notes and My Notes)

## Installation

### Prerequisites

- [Node.js](https://nodejs.org/) 18 or later
- npm (bundled with Node.js)

### Steps

```bash
# Clone the repository
git clone https://github.com/oooShiny/podcast-studio.git
cd podcast-studio

# Install dependencies
npm install

# Copy the example environment file
cp .env.example .env
```

Edit `.env` and fill in your own values:

| Variable | Required | Purpose |
|---|---|---|
| `PORT` | No — defaults to `3000` | Port the server listens on |
| `HOST_PASSWORD` | Recommended | Password for the **host** role (recording controls, `/settings`, plugin management) |
| `MEMBER_PASSWORD` | Recommended | Password for the **member** role (co-host/regular participant) |
| `GUEST_PASSWORD` | Recommended | Password for the **guest** role (invited participants) |
| `WEBHOOK_SECRET` | No | Secret for the GitHub auto-deploy webhook (`POST /webhook`); leave unset to disable |
| `GOOGLE_VISION_API_KEY` | No | Enables OCR in Prep Notes, via the bundled `google-vision-ocr` plugin |
| `DEMO_MODE` | No | Turns on guardrails for a public demo deployment — see [Public Demo Deployments](#public-demo-deployments) |
| `DEMO_WIPE_INTERVAL_MINUTES` | No — defaults to `25` | How often `DEMO_MODE` wipes all demo data |
| `DEMO_WIPE_MAX_DEFER_CYCLES` | No — defaults to `3` | Max consecutive wipes deferred while a room is active |
| `DEMO_STORAGE_CAP_MB` | No — defaults to `300` | Combined size cap (clips/screenshots/branding) in `DEMO_MODE` |
| `ALLOWED_ORIGIN` | No | Extra origin allowed to call the API cross-origin (CORS); same-origin only if unset, in every mode. `DEMO_ALLOWED_ORIGIN` is accepted as the old name |
| `FREE_MODE` | No | Public, studio-only instance with room-scoped access and local-only recording — see [Free Studio Mode](#free-studio-mode) |
| `FREE_MAX_ROOMS` / `FREE_MAX_PARTICIPANTS` / `FREE_ROOM_IDLE_MINUTES` | No — default `200` / `5` / `120` | Capacity limits for `FREE_MODE` |
| `FREE_STATS_TOKEN` | No | Turns on `GET /api/free-stats` (anonymous usage counts) for `FREE_MODE`; send it as `Authorization: Bearer <token>`. Unset, the endpoint 404s |

> If a role password is left unset, that role falls back to an insecure default (`host123` / `member123` / `guest`, see `lib/auth.js`). Always set your own before running anywhere beyond `localhost`.

## Getting Started

```bash
npm start
```

Open `http://localhost:3000` in your browser and log in with one of the passwords from your `.env`.

- **Host** — full control: recording, `/settings` (branding/theme, plugin management), everything members and guests can do.
- **Member / Guest** — join recording sessions. Share `http://<your-server>:3000` with them (or your local IP, e.g. `http://192.168.1.x:3000`, for same-network testing) so they can log in with their own role password.

Typical flow:

1. Everyone opens the link and joins the same room, connecting over WebRTC (grant camera/mic permissions when prompted).
2. Each participant clicks record — audio is captured locally in their own browser (see [How Recording Works](#how-recording-works) below).
3. After the session, each participant downloads their own recording; the host collects and syncs them in post.
4. Optional: use `/prep` ahead of time to build out an episode — upload sources, scrub video for timestamps, write shared notes.
5. Optional: use `/settings` (host only) to customize the UI theme/branding and enable or disable [plugins](#plugins).

To test with multiple participants on the same machine, just open additional browser tabs.

## How Recording Works

Each participant records their own microphone audio locally in the browser using the MediaRecorder API, then streams it to the server in small chunks as they go. This means:

1. **Full quality** — audio is captured before any WebRTC compression
2. **Crash-resistant** — chunks upload continuously during the session instead of one big upload at the end
3. **Sync markers** — a short tone plays (and gets recorded) at the start and stop of each track, making it easy to line tracks up later
4. **Independent tracks** — the server stitches each participant's chunks into one `.webm` file per person; a local copy can also be downloaded directly from the browser as a backup

After recording, the host browses, downloads, and manages all sessions and tracks from `/settings`, then syncs them in a DAW or editor (Audacity, Reaper, Descript, etc.).

## Deployment Options

### Option A: VPS (Recommended for simplicity)

1. Get a small VPS ($5/month — DigitalOcean, Hetzner, Linode, etc.)
2. Install Node.js 18+
3. Clone this project and run `npm install`
4. Set up a reverse proxy (Nginx/Caddy) with HTTPS (required for WebRTC)
5. Run with `node server.js` or use PM2 for process management

Example Caddy config:
```
podcast.yourdomain.com {
    reverse_proxy localhost:3000
}
```

### Option B: Fly.io (Free tier available)

```bash
fly launch
fly deploy
```

### Option C: Railway / Render

Push to a Git repo and connect it — both platforms auto-detect Node.js.

### Option D: Docker

A prebuilt image is published to GitHub Container Registry on every push to `main`:

```bash
docker run -d \
  --name podcast-studio \
  -p 3000:3000 \
  -e HOST_PASSWORD=changeme \
  -e MEMBER_PASSWORD=changeme \
  -e GUEST_PASSWORD=changeme \
  -v podcast-studio-data:/app/recordings \
  -v podcast-studio-clips:/app/clips \
  -v podcast-studio-prep-notes:/app/prep-notes \
  -v podcast-studio-prep-sources:/app/prep-sources \
  -v podcast-studio-screenshots:/app/screenshots \
  -v podcast-studio-branding:/app/branding \
  ghcr.io/oooshiny/podcast-studio:latest
```

Or build the image yourself from a local clone with `docker build -t podcast-studio .`.

## Updating

Podcast Studio ships **core updates** (server.js, `lib/`, `public/`) as versioned
GitHub Releases, separately from any plugins or product-specific customization
you've added — an update never touches `plugins/` or any stored data. This works
for any instance running this codebase, including forks with no shared git
history with this repo, not just direct clones.

How you pick up new core releases depends on how you deployed:

- **Any git or plain-file instance** (including diverged forks): go to `/settings` →
  **Updates**, which checks this repo's latest core release and offers an
  **Update now** button that downloads and applies just the core files, then
  restarts. No git history in common with this repo is required.
- **VPS/PM2 instance you administer, with a webhook configured**: point a GitHub
  webhook at `POST /webhook` with `WEBHOOK_SECRET` set (see
  [Public Demo Deployments](#public-demo-deployments) below) — every push to `main`
  triggers a full `git pull` (everything tracked in this repo, not just core) and
  restart automatically. This is a separate, opt-in mechanism for people who own
  this exact repo checkout — most self-hosted/forked installs should use the
  Settings panel above instead.
- **Docker**: pull the latest image and recreate the container —
  `docker pull ghcr.io/oooshiny/podcast-studio:latest` — or run
  [Watchtower](https://containrrr.dev/watchtower/) alongside it to automate that:
  ```bash
  docker run -d \
    --name watchtower \
    -v /var/run/docker.sock:/var/run/docker.sock \
    containrrr/watchtower podcast-studio
  ```

The `/settings` → Updates panel always shows whether a newer core release exists,
regardless of how the instance was deployed — it just can't apply the update itself
for Docker (the app can't replace its own container from inside itself). Applying a
core update shells out to the system `tar` binary, so `tar` must be on `PATH`.

## Public Demo Deployments

Want prospective users to try Podcast Studio without installing anything? Run a public,
single-shared-instance demo by setting `DEMO_MODE=1` in `.env`. This turns on:

- **Local-only recording** — `/api/upload-chunk` and `/api/finalize` become no-ops; nothing
  written to disk on the server. Each participant's full-quality recording still exists in
  their own browser and can be downloaded directly, same as always.
- **No Prep Notes file uploads** — uploading video/audio/image/PDF sources returns a 403;
  URL/bookmark sources keep working since they never touch server disk.
- **Tighter upload caps** — clips, screenshots, and branding images get lower size limits
  (5MB / 3MB / 2MB respectively, vs. 20MB / 10MB / 8MB normally), plus a combined
  `DEMO_STORAGE_CAP_MB` (default 300MB) backstop across those three directories.
- **Scheduled full data wipe** — every `DEMO_WIPE_INTERVAL_MINUTES` (default 25), all
  recordings, prep notes/sources, screenshots, clips, and branding are deleted and studio
  settings reset to defaults. A wipe is deferred (up to `DEMO_WIPE_MAX_DEFER_CYCLES` times)
  while a room is actively in use, so it won't cut off a live session.
- **Rate limiting** — login attempts and general API traffic are capped per IP.
- **Restrictive CORS** — no wildcard `Access-Control-Allow-Origin`; set `ALLOWED_ORIGIN`
  if your front end is served from a different origin, otherwise same-origin only.

Before exposing a demo publicly:

- Use **dedicated demo-only passwords** for `HOST_PASSWORD` / `MEMBER_PASSWORD` /
  `GUEST_PASSWORD` — never reuse a real deployment's.
- Don't set `GOOGLE_VISION_API_KEY` (or drop `google-vision-ocr` from `PLUGINS_ENABLED`)
  on a public demo box — that plugin calls a paid Google Cloud Vision API with no
  usage limiting, so an anonymous visitor could run up real charges.
- Only set `WEBHOOK_SECRET` on a demo box if you specifically want auto-deploy enabled
  there too — it's HMAC-verified, so it's safe, just don't enable it by accident.
- The login password is stored in the browser's `localStorage` for auto-reconnect, same
  as in a normal deployment — this is a pre-existing tradeoff, not something `DEMO_MODE`
  changes.

`DEMO_MODE` is entirely opt-in and changes no behavior for a normal self-hosted instance.

`deploy/fly.demo.toml` is a ready-made Fly.io config for a demo instance (no volume,
stops when idle).

## Free Studio Mode

`FREE_MODE=1` runs a public, studio-only instance. There are no shared passwords: a
visitor clicks **Create a room**, becomes that room's host, and shares the `?room=` link.
Everyone else who opens the link joins as a guest. Access tokens are scoped to a single
room, so a token from one room can't be used in another.

- Prep, editor, settings, plugins, and the update webhook are switched off server-side (404).
- Recordings are never stored on the server — each participant downloads their own.
- Rooms are capped (`FREE_MAX_PARTICIPANTS`, default 5) and expire when empty for
  `FREE_ROOM_IDLE_MINUTES`; rate limiting and same-origin CORS are on, as in `DEMO_MODE`.
- Run it as its own deployment, separate from any demo or private instance.
- `deploy/fly.free.toml` is a ready-made Fly.io config. Keep the machine running:
  rooms live in memory, so a stop or restart ends every open room.

### Usage counts

A free instance keeps anonymous running totals: rooms created, rooms that two or more
people actually used, joins, takes and minutes recorded, the most people in each room,
and how often people were turned away (room full, instance at capacity, rate limit).
Each count is kept as an all-time total and per UTC day. Only numbers are stored: no
IPs, names, room IDs, browser details or chat.

- Counts are saved to `free-stats.json` in `DATA_DIR` once a minute and on shutdown.
  Put `DATA_DIR` on a volume to keep them across deploys (`deploy/fly.free.toml` does).
- Set `FREE_STATS_TOKEN` to read them:
  `curl -H "Authorization: Bearer $FREE_STATS_TOKEN" https://<host>/api/free-stats`.
  The response also shows what's live right now (open rooms, people connected, takes
  in progress). Minutes from a take still running are added when it stops.
- Recording time is the host's start-to-stop span. The server never sees the audio, so
  a take the host never stops is counted until the room empties.

## TURN Relay (optional)

By default peers connect directly using public STUN servers, which works for most
networks. Some (strict corporate firewalls, certain mobile carriers) block that, and
those users can't join. Configuring a TURN server gives the client a relay fallback;
direct connections are still preferred, so only the connections that need it use relay
bandwidth.

Set either `TURN_KEY_ID` + `TURN_KEY_API_TOKEN` (Cloudflare Realtime TURN) or
`TURN_URLS` + `TURN_SECRET` (self-hosted coturn with `use-auth-secret`) — see
`.env.example`. The server hands authenticated clients short-lived credentials via
`GET /api/ice-servers`; with neither configured it returns STUN only. If credential
generation fails, it also falls back to STUN rather than blocking calls.

Two safeguards come with it. Outgoing video is capped at 500 kbps on connections
whose far end is a relay (direct connections keep full quality), which bounds relay
bandwidth cost. And if a connection drops, the client restarts ICE (up to 3 attempts)
with freshly fetched credentials instead of ending the call.

### Usage alerts (Cloudflare TURN)

`scripts/turn-usage-alert.js` checks your Cloudflare TURN egress and alerts at 50/80/100%
of a monthly budget (default 1,000 GB, the free tier) and on a 24-hour spike. Run it on a
schedule, e.g. `*/30 * * * * node scripts/turn-usage-alert.js`. It needs
`CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (an API token with *Account Analytics:
Read*). Set `ALERT_WEBHOOK_URL` for Slack/Discord; without one it prints to stderr and exits
non-zero, so cron mail or a failing CI job still notifies you. Each level alerts once per
month, and a failed check alerts too. Tunables (`TURN_MONTHLY_BUDGET_GB`,
`TURN_ALERT_PERCENTS`, `TURN_DAILY_ALERT_GB`) are documented at the top of the script.

To verify the relay actually works, open the studio with `?relay=1` — this forces all
media through TURN. Test from a phone on cellular, since same-network tests never
exercise the relay.

## HTTPS Requirement

WebRTC requires HTTPS in production (except on localhost). Any deployment method above handles this — just make sure you're not trying to run plain HTTP on a public server.

## Architecture

```
┌─────────────────┐     WebSocket      ┌──────────────┐
│  Participant A   │◄──── signaling ───►│   Server     │
│  (Browser)       │                    │  (Node.js)   │
│                  │     WebSocket      │              │
│  ┌────────────┐  │◄──── signaling ───►│  - Rooms     │
│  │ MediaRec.  │  │                    │  - Relay     │
│  │ (local)    │  │     WebRTC p2p     │              │
│  └────────────┘  │◄═══════════════════►  No media    │
│                  │     audio/video    │  touches     │
└─────────────────┘                    │  the server  │
        ▲                              └──────────────┘
        │ WebRTC p2p
        ▼
┌─────────────────┐
│  Participant B   │
│  (Browser)       │
│  ┌────────────┐  │
│  │ MediaRec.  │  │
│  │ (local)    │  │
│  └────────────┘  │
└─────────────────┘
```

The server handles signaling (helping peers find each other) and, separately, receives each participant's recorded audio as it streams in over HTTP in small chunks for storage (see [How Recording Works](#how-recording-works)). The live audio/video shown above is a different path — it flows directly between participants over WebRTC and never touches the server.

## Plugins

Podcast Studio has a small plugin system: drop a folder into `plugins/`, restart the server, and it's picked up automatically — no edits to `server.js` or the frontend needed. Two examples ship in the repo:

- `plugins/hello-world` — the minimal scaffold, good starting point for a copy/paste
- `plugins/google-vision-ocr` — a real plugin: adds `POST /api/ocr` (used by Prep Notes' OCR feature), backed by `GOOGLE_VISION_API_KEY`

### Managing plugins

- **Hard gate, boot-time:** set `PLUGINS_ENABLED` in `.env` to a comma-separated list of plugin names to load only those (omit it to load every plugin found under `plugins/`).
- **Soft toggle, live:** as host, go to `/settings` → Plugins, and flip any plugin on/off. No restart needed — its routes and sidebar tab stop matching immediately. This is persisted in `plugins-settings.json`.

### Creating a plugin

1. Create a folder under `plugins/`, e.g. `plugins/my-plugin/`.

2. Add `manifest.json`:

   ```json
   {
     "name": "my-plugin",
     "version": "1.0.0"
   }
   ```

3. Add `index.js`, exporting any combination of:

   ```js
   module.exports = {
     // HTTP routes, checked in order against every incoming request
     routes: [
       { method: "GET", match: (url) => url === "/api/plugins/my-plugin", handler: handleMyRoute },
     ],

     // WebSocket message handlers, keyed by msg.type
     wsHandlers: {
       "my-message-type": (ws, msg, state) => { /* ... */ },
     },

     // Called once at server boot with a context scoped to this plugin
     init(ctx) {
       // ctx.rootDir          — project root
       // ctx.dirs             — core data directories (recordings, prep-notes, etc.)
       // ctx.rooms            — live room/participant state
       // ctx.broadcast(...)   — send a message to everyone in a room
       // ctx.pluginDir(name)  — creates/returns plugins-data/<name>, your own storage namespace
     },

     // Called when a WebSocket connection closes
     onClose(ws, state) {},
   };
   ```

4. Optional — add a sidebar tab in the studio UI via `plugins/my-plugin/public/tab.js`. It's auto-injected on page load whenever the plugin is enabled:

   ```js
   window.PodcastStudioPlugins.registerSidebarTab({
     id: "my-plugin",
     label: "My Plugin",
     panelHTML: `<div class="panel-section">Hello from my plugin!</div>`,
     onMount(panel) {
       // panel is the mounted DOM node for panelHTML — wire up fetch calls, listeners, etc.
     },
   });
   ```

   Any other static file under `plugins/my-plugin/public/` is served at `/plugins/my-plugin/<filename>`.

5. Restart the server. Your plugin now shows up in `GET /api/plugins` and in the host's `/settings` → Plugins list.

Plugins write to their own isolated directory (`plugins-data/<name>/`, via `ctx.pluginDir(name)`) rather than the core `recordings/`, `prep-notes/`, etc. directories.

## Limitations (Prototype)

- **Manual track alignment** — a sync tone is embedded at the start/stop of each recording, but tracks still need to be lined up by ear/marker in post-production
- **Mesh networking** — works well for 2–5 people, would need an SFU for larger groups
- **No reconnection** — if a participant's connection drops, they need to rejoin
- **WebM format** — some DAWs prefer WAV/MP3 (easy to convert with ffmpeg)

## Future Improvements

- [ ] WAV recording option for higher quality
- [ ] Automatic track alignment (auto-detect the sync tone and align tracks, instead of just marking them)
- [ ] Video recording (separate high-quality track per participant)
- [ ] Inline playback/timestamping for uploaded audio sources in Prep Notes

## Converting WebM to WAV

```bash
# Single file
ffmpeg -i recording.webm -ar 44100 recording.wav

# Batch convert all files in a directory
for f in *.webm; do ffmpeg -i "$f" -ar 44100 "${f%.webm}.wav"; done
```

## License

Podcast Studio is free software, licensed under the
[GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only).

You can use, modify, and self-host it for any purpose. If you run a modified version
as a network service that other people use, the AGPL requires you to offer those users
the source code of your modified version under the same license.
