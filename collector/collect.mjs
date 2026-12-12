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
const absorb = (json) => {
  for (const a of findAll(json, 'ad_archive_id')) if (a.snapshot) ads.set(a.ad_archive_id, a);
  const conn = findAll(json, 'search_results_connection')[0];
  if (conn && typeof conn.search_results_connection.count === 'number') total = conn.search_results_connection.count;
};

const started = Date.now();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ locale: 'en-US' });
page.on('response', async (res) => {
  if (!res.url().includes('/api/graphql')) return;
  try {
    const text = await res.text();
    graphqlResponses++;
    for (const line of text.split('\n')) if (line.trim()) absorb(JSON.parse(line));
  } catch { /* non-JSON response */ }
});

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

if (status === 'ok') {
  for (let i = 0; i < maxScrolls && (total === null || ads.size < total); i++) {
    const before = ads.size;
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(2000 + Math.random() * 1500);
    if (ads.size === before) { await page.waitForTimeout(2500); if (ads.size === before) break; }
  }
}
await browser.close();

const result = {
  status, url, firstHttpStatus: firstStatus, finalUrl: page.url(), pageTitle: title,
  totalReported: total, collected: ads.size, graphqlResponses,
  seconds: Math.round((Date.now() - started) / 1000), collectedAt: new Date().toISOString(),
  ads: [...ads.values()],
};
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(result));
console.log(JSON.stringify({ ...result, ads: undefined }, null, 2));
if (status !== 'ok') process.exitCode = 2;
