// Meta Ad Library collector: plain headless Chromium, no stealth.
// If Meta shows anything beyond its automatic JS check, we stop and report.
// Usage: node collector/collect.mjs --page 311353912066626 [--max-scrolls 15] [--out data/x.json]
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), [])
);
const pageId = args.page;
const query = args.query;
const maxScrolls = Number(args['max-scrolls'] ?? 15);
const out = args.out ?? `data/meta-${pageId ?? encodeURIComponent(query)}.json`;
if (!pageId && !query) throw new Error('pass --page <id> or --query <text>');

const url = pageId
  ? `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=ALL&view_all_page_id=${pageId}&search_type=page&media_type=all`
  : `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=ALL&q=${encodeURIComponent(query)}&search_type=keyword_unordered&media_type=all`;

function findAll(o, key, acc = []) {
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (k === key) acc.push(o); findAll(v, key, acc); }
  return acc;
}

const ads = new Map();
let total = null;
let graphqlResponses = 0;
let hasNextPage = null;
const gqlLog = []; // per GraphQL response: query name, http status, ads, errors
const rounds = []; // per scroll round
const absorb = (json) => {
  let n = 0;
  for (const a of findAll(json, 'ad_archive_id')) if (a.snapshot) { ads.set(a.ad_archive_id, a); n++; }
  const conn = findAll(json, 'search_results_connection')[0]?.search_results_connection;
  if (conn) {
    if (typeof conn.count === 'number') total = conn.count;
    if (conn.page_info) hasNextPage = conn.page_info.has_next_page;
  }
  return n;
};

const started = Date.now();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ locale: 'en-US' });
// Skip images, video and fonts: we only need the JSON, and media is most of the load time.
await page.route('**/*', (route) =>
  ['image', 'media', 'font'].includes(route.request().resourceType()) ? route.abort() : route.continue());
const pending = new Set(); // response handlers still parsing
page.on('response', (res) => {
  if (!res.url().includes('/api/graphql')) return;
  const job = handle(res); pending.add(job); job.finally(() => pending.delete(job));
});
async function handle(res) {
  const name = new URLSearchParams(res.request().postData() ?? '').get('fb_api_req_friendly_name');
  const entry = { name, http: res.status(), ads: 0, errors: null };
  gqlLog.push(entry);
  try {
    const text = await res.text();
    graphqlResponses++;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      const json = JSON.parse(line);
      entry.ads += absorb(json);
      if (json.errors) entry.errors = json.errors.map((e) => e.message ?? e.summary ?? 'error').slice(0, 3);
    }
  } catch { entry.errors = entry.errors ?? ['non-JSON response']; }
}

let status = 'ok';
const firstResponse = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
const firstStatus = firstResponse?.status();
// Meta's automatic JS check reloads the page by itself; give it time.
try {
  await page.waitForFunction(() => document.documentElement.innerHTML.includes('ad_archive_id'), null, { timeout: 30000 });
} catch { /* handled below */ }

const html = await page.content();
for (const m of html.matchAll(/<script type="application\/json"[^>]*>([\s\S]*?)<\/script>/g)) {
  if (m[1].includes('ad_archive_id')) { try { absorb(JSON.parse(m[1])); } catch {} }
}
const title = await page.title();
const visible = await page.evaluate(() => document.body?.innerText ?? '');
const loginWall = page.url().includes('/login');
const captcha = /checkpoint|captcha/i.test(page.url()) || /security check|confirm you.?re (a )?human|captcha/i.test(visible);
if (loginWall || captcha) status = loginWall ? 'login_wall' : 'captcha';
else if (ads.size === 0) status = html.includes('__rd_verify') ? 'challenge_not_passed' : 'no_ads_found';

const isPagination = (r) => r.url().includes('/api/graphql') &&
  (r.request().postData() ?? '').includes('AdLibrarySearchPaginationQuery');
let stopReason = status === 'ok' ? 'max_scrolls' : status;
if (status === 'ok') {
  for (let i = 0; i < maxScrolls; i++) {
    if (total !== null && ads.size >= total) { stopReason = 'all_collected'; break; }
    if (hasNextPage === false) { stopReason = 'no_next_page'; break; }
    const before = ads.size;
    let got = false;
    // Up to 3 attempts: nudge up then to the bottom so the infinite-scroll observer fires again.
    for (let attempt = 1; attempt <= 3 && !got; attempt++) {
      const wait = page.waitForResponse(isPagination, { timeout: 5000 * attempt }).then(() => true, () => false);
      await page.evaluate(() => window.scrollBy(0, -800));
      await page.waitForTimeout(100);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      got = await wait;
      if (got) await Promise.all([...pending]); // wait for parsing, not a fixed timer
      rounds.push({ round: i + 1, attempt, gotResponse: got, ads: ads.size });
    }
    if (!got) { stopReason = 'no_response_after_retries'; break; }
    if (ads.size === before && hasNextPage !== true) { stopReason = 'no_new_ads'; break; }
    await page.waitForTimeout(250 + Math.random() * 250); // short polite pause
  }
}
await browser.close();

const result = {
  status, url, firstHttpStatus: firstStatus, finalUrl: page.url(), pageTitle: title,
  totalReported: total, collected: ads.size, graphqlResponses, stopReason, hasNextPage,
  seconds: Math.round((Date.now() - started) / 1000), collectedAt: new Date().toISOString(),
  ads: [...ads.values()],
};
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(result));
console.log(JSON.stringify({ ...result, ads: undefined }, null, 2));
console.log('graphql:', JSON.stringify(gqlLog));
console.log('rounds:', JSON.stringify(rounds));
if (status !== 'ok') process.exitCode = 2;
