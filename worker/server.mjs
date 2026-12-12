// Always-on collector worker (Render). Plain Node, no framework.
//   GET  /health   -> { ok, browser, queue, running }   (ping it to keep a free instance awake)
//   POST /collect  -> 202; body { storeId, searchId?, force? }; header Authorization: Bearer $WORKER_SECRET
// One warm Chromium, one job at a time, in-memory FIFO queue. Pending `searches` rows are also polled from
// the database so nothing is lost if the site's call failed or this process restarted.
// Env: DATABASE_URL, WORKER_SECRET, PORT (set by Render).
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { chromium } from 'playwright';
import { connect, migrate, setSearch } from '../collector/store.mjs';
import { collectApp } from '../collector/jobs.mjs';
import { JobQueue } from './queue.mjs';

const JOBS_PER_BROWSER = 25;
const POLL_MS = 60_000;
const SHUTDOWN_GRACE_MS = 25_000;

for (const name of ['DATABASE_URL', 'WORKER_SECRET']) {
  if (!process.env[name]) {
    console.error(`${name} is not set. The worker needs DATABASE_URL and WORKER_SECRET (see .env.example).`);
    process.exit(1);
  }
}
const secret = Buffer.from(process.env.WORKER_SECRET);
const port = Number(process.env.PORT) || 8787;
const log = (...a) => console.log(new Date().toISOString(), ...a);

const sql = connect();
await migrate(sql);

const queue = new JobQueue();
let browser = null;
let jobsOnBrowser = 0;
let shuttingDown = false;
let working = null; // promise of the drain loop while it runs

async function launchBrowser() {
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  b.on('disconnected', () => { if (browser === b) { browser = null; log('browser disconnected'); } });
  browser = b;
  jobsOnBrowser = 0;
  log('browser up');
  return b;
}

/** The warm browser; relaunched if it died or has served enough jobs (memory hygiene). */
async function getBrowser() {
  if (browser && browser.isConnected() && jobsOnBrowser >= JOBS_PER_BROWSER) {
    log(`recycling browser after ${jobsOnBrowser} jobs`);
    const old = browser; browser = null;
    await old.close().catch(() => {});
  }
  return browser?.isConnected() ? browser : launchBrowser();
}

async function runJob(job) {
  const searchId = job.searchIds[0] ?? null;
  log(`job ${job.id} start`, { searchId, force: job.force, queued: queue.size });
  let status = 'failed';
  try {
    const b = await getBrowser();
    jobsOnBrowser++;
    ({ status } = await collectApp(sql, b, { storeId: job.storeId, searchId, force: job.force, shouldStop: () => shuttingDown, log }));
  } catch (err) {
    log(`job ${job.id} error`, err);
  }
  // Searches merged into this job (same app, queued or running) share its outcome.
  await setSearch(sql, job.searchIds.slice(1), status).catch((e) => log('setSearch failed', e));
  log(`job ${job.id} ${status}`);
}

function drain() {
  if (working) return;
  working = (async () => {
    let job;
    while (!shuttingDown && (job = queue.next())) {
      try { await runJob(job); } finally { queue.done(); }
    }
  })().finally(() => { working = null; });
}

function enqueue(req) {
  const r = queue.enqueue(req);
  log(`enqueue ${req.storeId}: ${r.status}`, { searchId: req.searchId ?? null });
  drain();
  return r;
}

let polling = false;
/** Claim 'pending' searches (oldest first, last 24h) so none is lost; the queue dedupes by app. */
async function pollPending() {
  if (polling || shuttingDown) return;
  polling = true;
  try {
    for (let i = 0; i < 20; i++) {
      const [row] = await sql`
        update searches set status = 'collecting'
        where id = (select id from searches
                    where status = 'pending' and store_id is not null and created_at > now() - interval '24 hours'
                    order by created_at limit 1 for update skip locked)
        returning id, store_id`;
      if (!row) break;
      enqueue({ storeId: row.store_id, searchId: Number(row.id) });
    }
  } catch (err) {
    log('poll failed', err);
  } finally {
    polling = false;
  }
}

const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

function authorized(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
  if (!m) return false;
  const given = Buffer.from(m[1]);
  return given.length === secret.length && timingSafeEqual(given, secret);
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 10_000) throw new Error('body too large');
  }
  return raw ? JSON.parse(raw) : {};
}

const server = http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url ?? '/', 'http://x');
    if (req.method === 'GET' && pathname === '/health') {
      return json(res, 200, {
        ok: true, browser: browser?.isConnected() ? 'up' : 'down', queue: queue.size, running: queue.runningId,
      });
    }
    if (req.method === 'POST' && pathname === '/collect') {
      if (!authorized(req)) return json(res, 401, { error: 'unauthorized' });
      if (shuttingDown) return json(res, 503, { error: 'shutting down' });
      let body;
      try { body = await readJson(req); } catch { return json(res, 400, { error: 'invalid JSON' }); }
      const storeId = String(body.storeId ?? '');
      if (!/^\d{5,}$/.test(storeId)) return json(res, 400, { error: 'storeId required' });
      const searchId = Number.isInteger(Number(body.searchId)) && body.searchId != null ? Number(body.searchId) : null;
      const { status } = enqueue({ storeId, searchId, force: body.force === true });
      return json(res, 202, { accepted: true, status });
    }
    json(res, 404, { error: 'not found' });
  } catch (err) {
    log('request error', err);
    json(res, 500, { error: 'internal error' });
  }
});

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`${signal}: finishing current batch`);
  server.close();
  await Promise.race([working, new Promise((r) => setTimeout(r, SHUTDOWN_GRACE_MS))]);
  await browser?.close().catch(() => {});
  await sql.end({ timeout: 5 }).catch(() => {});
  log('bye');
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Boot: searches left 'collecting' by a previous process are lost work, so put them back in line.
await sql`update searches set status = 'pending' where status = 'collecting' and created_at > now() - interval '24 hours'`;
server.listen(port, () => log(`worker listening on :${port}`));
await launchBrowser().catch((err) => log('browser launch failed (will retry per job)', err));
await pollPending();
setInterval(pollPending, POLL_MS).unref();
