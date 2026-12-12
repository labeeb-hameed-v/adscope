# Collector worker image (Render). Playwright's image ships Chromium and its system libraries.
# The tag must match the playwright version pinned in worker/package.json.
FROM mcr.microsoft.com/playwright:v1.66.0-noble

ENV NODE_ENV=production
WORKDIR /app

# Only the worker's runtime deps (playwright + postgres), not the Next.js site's.
COPY worker/package.json worker/package-lock.json ./
RUN npm ci --omit=dev

COPY collector ./collector
COPY db ./db
COPY worker/server.mjs worker/queue.mjs ./worker/

# Render injects PORT; DATABASE_URL and WORKER_SECRET come from the service's env vars.
CMD ["node", "worker/server.mjs"]
