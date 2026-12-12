# adscope

See every Meta ad an iOS app is running. Next.js site on Vercel, Postgres on Neon, and an always-on collector worker on Render.

## How collection works

1. The site records a search and calls the worker: `POST ${WORKER_URL}/collect` (Bearer `WORKER_SECRET`, 3s timeout).
2. If that call fails the search stays `pending`; the worker also polls `pending` searches (last 24h) every 60s and on boot, so nothing is lost.
3. The worker keeps one warm headless Chromium (plain Playwright, no stealth, no proxies) and runs one job at a time. A job looks up the app on the App Store, finds its Facebook pages, reads Meta's own active and all-time totals, then pages through the ads, saving each batch. If Meta shows a captcha, a login wall or "Rate limit exceeded", the job stops and records it. Datacenter IPs usually get rate limited after the first page; that is expected.
4. The site polls `/api/status` and refreshes while ads land.

Pre-load demo apps from your own machine (residential IP, usually gets further): `DATABASE_URL=... node collector/collect.mjs --app <App Store id>` (`--force` ignores the "collected <24h ago" skip, `--full` re-collects history).

## Collector worker on Render

Files: `worker/server.mjs`, `Dockerfile`, `render.yaml`.

The Blueprint uses the Docker runtime because Render's native Node runtime may lack the system libraries Chromium needs (and `npx playwright install --with-deps` needs root). The image is `mcr.microsoft.com/playwright:v1.66.0-noble`, so the tag must match the `playwright` version pinned in `worker/package.json` (the worker installs only `playwright` and `postgres`). If you bump Playwright, bump both. If you ever want the native runtime instead, use `buildCommand: npm ci && npx playwright install chromium` and `startCommand: node worker/server.mjs`, and expect missing-library errors.

Deploy:

1. Render dashboard: New > Blueprint, pick this repo. It creates the `adscope-worker` web service (free plan, Docker, health check `/health`).
2. When prompted, set `DATABASE_URL` to the Neon connection string. `WORKER_SECRET` is generated for you.
3. After the first deploy, copy the service URL (for example `https://adscope-worker.onrender.com`) and the generated `WORKER_SECRET` into the site's Vercel env vars as `WORKER_URL` and `WORKER_SECRET`, then redeploy the site.
4. Free instances sleep after 15 minutes without traffic. Point UptimeRobot (or similar) at `https://<service>/health` every 5 minutes to keep it awake.

Endpoints: `GET /health` returns `{ ok, browser: 'up'|'down', queue, running }`. `POST /collect` takes `{ storeId, searchId?, force? }` and returns 202.

## Environment variables

See `.env.example`: `DATABASE_URL` (site, worker, CLI), `WORKER_URL` (site), `WORKER_SECRET` (site and worker), `PORT` (set by Render).

## Scripts

`npm run dev`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.
