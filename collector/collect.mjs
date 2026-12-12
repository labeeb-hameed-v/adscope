// Adscope Meta collector CLI. Every search and every ad is stored in Postgres (DATABASE_URL).
//
//   node collector/collect.mjs --search "Cal AI"        # find the app, discover its pages, collect
//   node collector/collect.mjs --app 6480417616          # same, by App Store id
//   node collector/collect.mjs --page 311353912066626    # one Facebook page
//   node collector/collect.mjs --refresh-all             # nightly: active-only refresh of every known page
// Options: --search-id <id> (row created by the site), --max-requests <n>, --concurrency <n>, --full
import { chromium } from 'playwright';
import { libraryUrl, newContext, collect, storeIdFromAd } from './meta.mjs';
import { connect, migrate, saveAds, markStopped, linkAppPages, recordRun } from './store.mjs';

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const opt = (name, dflt) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : dflt; };
const maxRequests = Number(opt('max-requests', 200));
const concurrency = Number(opt('concurrency', 3));
const forceFull = flag('full');

const sql = connect();
await migrate(sql);

async function lookupApp({ storeId, term }) {
  const url = storeId
    ? `https://itunes.apple.com/lookup?id=${storeId}`
    : `https://itunes.apple.com/search?entity=software&limit=1&term=${encodeURIComponent(term)}`;
  const res = await fetch(url);
  const app = (await res.json()).results?.[0];
  if (!app) return null;
  const row = { store_id: String(app.trackId), name: app.trackName, developer: app.sellerName ?? app.artistName,
    icon_url: app.artworkUrl512 ?? app.artworkUrl100, store_url: app.trackViewUrl, website: app.sellerUrl ?? null };
  await sql`insert into apps ${sql(row)} on conflict (store_id) do update set name = excluded.name,
    developer = excluded.developer, icon_url = excluded.icon_url, store_url = excluded.store_url,
    website = excluded.website, updated_at = now()`;
  return row;
}

/** Run tasks with a small pool of parallel tabs. */
async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx]); }
  }));
  return out;
}

async function collectPage(context, pageId, { searchId } = {}) {
  // First visit to a page = full history; after that only active ads are re-checked.
  const [pg] = await sql`select last_collected_at from fb_pages where page_id = ${pageId}`;
  const mode = forceFull || !pg?.last_collected_at ? 'full' : 'refresh';
  let newAds = 0;
  const r = await collect(context, libraryUrl({ pageId, activeOnly: mode === 'refresh' }), {
    maxRequests, onBatch: async (batch) => { newAds += await saveAds(sql, batch); },
  });
  let stopped = 0;
  if (r.status === 'ok' && mode === 'refresh' && r.stopReason === 'all_collected') {
    stopped = await markStopped(sql, pageId, r.ads.map((a) => String(a.ad_archive_id)));
  }
  // Only a finished full collection moves a page on to cheap refreshes; a capped one resumes as full next time.
  if (r.status === 'ok' && (mode === 'refresh' || r.stopReason === 'all_collected')) {
    await sql`update fb_pages set last_collected_at = now() where page_id = ${pageId}`;
  }
  await recordRun(sql, { ...r, pageId, mode, newAds, searchId, log: [...r.log, { stopped }] });
  console.log(JSON.stringify({ pageId, mode, status: r.status, stopReason: r.stopReason, total: r.totalReported,
    collected: r.collected, newAds, stopped, requests: r.requests, seconds: r.seconds, method: r.method }));
  if (r.log.some((l) => l.step !== 'goto')) console.log('diagnostics:', JSON.stringify(r.log));
  return r;
}

/** Keyword-search the app name and keep pages whose ads link to this App Store id. */
async function discoverPages(context, app, searchId) {
  const pageCounts = new Map();
  for (const term of [...new Set([app.name, app.name.split(/[:\-–|]/)[0].trim()])]) {
    const r = await collect(context, libraryUrl({ query: term }), { maxRequests: 8 });
    for (const a of r.ads) {
      if (storeIdFromAd(a) === app.store_id) pageCounts.set(String(a.page_id), (pageCounts.get(String(a.page_id)) ?? 0) + 1);
    }
    // Keyword results contain many other apps' ads too: store them all, every search is kept.
    const newAds = await saveAds(sql, r.ads);
    await recordRun(sql, { ...r, query: term, mode: 'discover', newAds, searchId });
    if (pageCounts.size) break;
  }
  await linkAppPages(sql, app.store_id, pageCounts);
  return [...pageCounts.keys()];
}

async function setSearch(searchId, status, storeId) {
  if (!searchId) return;
  await sql`update searches set status = ${status}, store_id = coalesce(${storeId ?? null}, store_id) where id = ${searchId}`;
}

const browser = await chromium.launch({ headless: true });
const searchIdArg = opt('search-id') ? Number(opt('search-id')) : null;
let exitCode = 0;
try {
  if (flag('refresh-all')) {
    const pages = await sql`select page_id from fb_pages p where exists (select 1 from app_pages ap where ap.page_id = p.page_id)
      order by last_collected_at nulls first`;
    await pool(pages.map((p) => p.page_id), concurrency, async (pageId) => {
      const ctx = await newContext(browser); try { return await collectPage(ctx, pageId); } finally { await ctx.close(); }
    });
  } else if (opt('page')) {
    const ctx = await newContext(browser);
    const r = await collectPage(ctx, opt('page'), { searchId: searchIdArg });
    if (r.status !== 'ok') exitCode = 2;
  } else if (opt('app') || opt('search')) {
    let searchId = searchIdArg;
    if (!searchId) {
      [{ id: searchId }] = await sql`insert into searches (query) values (${opt('app') ?? opt('search')}) returning id`;
    }
    await setSearch(searchId, 'collecting');
    const app = await lookupApp({ storeId: opt('app'), term: opt('search') });
    if (!app) { await setSearch(searchId, 'failed'); throw new Error('App not found on the App Store'); }
    await setSearch(searchId, 'collecting', app.store_id);
    console.log(`App: ${app.name} (${app.store_id})`);

    const ctx = await newContext(browser);
    const known = (await sql`select page_id from app_pages where store_id = ${app.store_id}`).map((r) => r.page_id);
    const pages = known.length ? known : await discoverPages(ctx, app, searchId);
    await ctx.close();
    console.log(`Pages: ${pages.join(', ') || 'none found'}`);
    const results = await pool(pages, concurrency, async (pageId) => {
      const c = await newContext(browser); try { return await collectPage(c, pageId, { searchId }); } finally { await c.close(); }
    });
    const ok = results.every((r) => r.status === 'ok');
    await setSearch(searchId, ok ? 'done' : 'failed');
    if (!ok) exitCode = 2;
  } else {
    console.error('Pass --search <name>, --app <store id>, --page <page id> or --refresh-all');
    exitCode = 1;
  }
} finally {
  await browser.close();
  await sql.end();
}
process.exitCode = exitCode;
