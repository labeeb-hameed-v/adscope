// Reusable collection jobs, shared by the always-on worker (worker/server.mjs) and the CLI (collect.mjs).
// Every function takes the sql client and (where needed) a Playwright browser, so callers own their lifecycle.
import { libraryUrl, newContext, collect, storeIdFromAd } from './meta.mjs';
import {
  saveAds, markStopped, linkAppPages, recordRun, saveMetaCounts, upsertApp, setSearch,
} from './store.mjs';
import { appRowFromItunes, isFresh } from './appinfo.mjs';

/** Meta's total for a result: the reported count, or 0 when Meta said nothing matched. */
const totalOf = (r) => r.totalReported ?? (r.status === 'ok' && r.stopReason === 'empty' ? 0 : null);

/** iTunes lookup by App Store id (or first search hit for a name); upserts the apps row. */
export async function lookupApp(sql, { storeId, term }) {
  const url = storeId
    ? `https://itunes.apple.com/lookup?id=${encodeURIComponent(storeId)}`
    : `https://itunes.apple.com/search?entity=software&limit=1&term=${encodeURIComponent(term)}`;
  const res = await fetch(url);
  const row = appRowFromItunes((await res.json()).results?.[0]);
  if (!row) return null;
  await upsertApp(sql, row);
  return row;
}

/**
 * Collect one Facebook page. Skips pages collected <24h ago unless `force`.
 * First visit = full history (active total first, then every ad); afterwards only active ads are re-checked.
 * Stops at the first captcha / login wall / rate limit and records it; never retries.
 */
export async function collectPage(sql, context, pageId, o = {}) {
  const { searchId = null, force = false, full = false, maxRequests = 200, shouldStop, log = console.log } = o;
  const [pg] = await sql`select last_collected_at from fb_pages where page_id = ${pageId}`;
  if (isFresh(pg?.last_collected_at, new Date(), force)) {
    log(JSON.stringify({ pageId, skipped: 'collected <24h ago' }));
    return { pageId, status: 'ok', stopReason: 'fresh', skipped: true };
  }
  const mode = full || !pg?.last_collected_at ? 'full' : 'refresh';
  let newAds = 0;
  const onBatch = async (batch) => { newAds += await saveAds(sql, batch); };

  if (mode === 'full') {
    // First page of the active view: cheap, and carries Meta's active total even if pagination later gets throttled.
    const a = await collect(context, libraryUrl({ pageId, activeOnly: true }), { firstPageOnly: true, shouldStop, onBatch });
    await recordRun(sql, { ...a, pageId, mode: 'active_total', newAds, searchId });
    if (a.status === 'ok') await saveMetaCounts(sql, pageId, { activeTotal: totalOf(a) });
    log(JSON.stringify({ pageId, step: 'active_total', status: a.status, total: a.totalReported, seconds: a.seconds }));
    if (a.status !== 'ok') return { pageId, ...a, mode, newAds };
  }

  const r = await collect(context, libraryUrl({ pageId, activeOnly: mode === 'refresh' }), { maxRequests, shouldStop, onBatch });
  let stopped = 0;
  if (r.status === 'ok' && mode === 'refresh' && r.stopReason === 'all_collected') {
    stopped = await markStopped(sql, pageId, r.ads.map((x) => String(x.ad_archive_id)));
  }
  if (r.status === 'ok') {
    await saveMetaCounts(sql, pageId, mode === 'full' ? { allTotal: totalOf(r) } : { activeTotal: totalOf(r) });
  }
  // Only a finished full collection moves a page on to cheap refreshes; a capped one resumes as full next time.
  if (r.status === 'ok' && (mode === 'refresh' || r.stopReason === 'all_collected')) {
    await sql`update fb_pages set last_collected_at = now() where page_id = ${pageId}`;
  }
  await recordRun(sql, { ...r, pageId, mode, newAds, searchId, log: [...r.log, { stopped }] });
  log(JSON.stringify({ pageId, mode, status: r.status, stopReason: r.stopReason, total: r.totalReported,
    collected: r.collected, newAds, stopped, requests: r.requests, seconds: r.seconds, method: r.method }));
  if (r.log.some((l) => l.step !== 'goto')) log('diagnostics:', JSON.stringify(r.log));
  return { pageId, ...r, mode, newAds, stopped };
}

/** Keyword-search the app name and keep pages whose ads link to this App Store id. */
export async function discoverPages(sql, context, app, { searchId = null, shouldStop } = {}) {
  const pageCounts = new Map();
  let ok = true;
  for (const term of [...new Set([app.name, app.name.split(/[:\-–|]/)[0].trim()])]) {
    const r = await collect(context, libraryUrl({ query: term }), { maxRequests: 8, shouldStop });
    for (const a of r.ads) {
      if (storeIdFromAd(a) === app.store_id) pageCounts.set(String(a.page_id), (pageCounts.get(String(a.page_id)) ?? 0) + 1);
    }
    // Keyword results contain many other apps' ads too: store them all, every search is kept.
    const newAds = await saveAds(sql, r.ads);
    await recordRun(sql, { ...r, query: term, mode: 'discover', newAds, searchId });
    ok = r.status === 'ok';
    if (pageCounts.size || !ok) break; // found pages, or Meta blocked us: stop rather than ask again
  }
  await linkAppPages(sql, app.store_id, pageCounts);
  return { pages: [...pageCounts.keys()], ok };
}

/**
 * Targeted flow for one App Store id: lookup, find pages, collect each (sequentially, one tab).
 * Keeps the linked searches row in step (collecting -> done | failed; back to pending if interrupted).
 * @returns {Promise<{ ok: boolean, status: 'done' | 'failed' | 'pending', storeId: string }>}
 */
export async function collectApp(sql, browser, { storeId, searchId = null, force = false, full = false, maxRequests = 200, shouldStop, log = console.log }) {
  await setSearch(sql, searchId, 'collecting');
  try {
    const app = await lookupApp(sql, { storeId });
    if (!app) {
      await setSearch(sql, searchId, 'failed');
      return { ok: false, status: 'failed', storeId };
    }
    await setSearch(sql, searchId, 'collecting', app.store_id);
    log(`App: ${app.name} (${app.store_id})`);

    let ok = true;
    const known = (await sql`select page_id from app_pages where store_id = ${app.store_id}`).map((r) => r.page_id);
    let pages = known;
    if (!known.length) {
      const ctx = await newContext(browser);
      try {
        const found = await discoverPages(sql, ctx, app, { searchId, shouldStop });
        pages = found.pages; ok = found.ok || found.pages.length > 0;
      } finally { await ctx.close(); }
    }
    log(`Pages: ${pages.join(', ') || 'none found'}`);

    let interrupted = false;
    for (const pageId of pages) {
      if (shouldStop?.()) { interrupted = true; break; }
      const ctx = await newContext(browser);
      try {
        const r = await collectPage(sql, ctx, pageId, { searchId, force, full, maxRequests, shouldStop, log });
        if (r.status !== 'ok') { ok = false; break; } // blocked by Meta: recorded, stop here
        if (r.stopReason === 'shutdown') { interrupted = true; break; }
      } finally { await ctx.close(); }
    }
    const status = interrupted ? 'pending' : ok ? 'done' : 'failed';
    await setSearch(sql, searchId, status);
    return { ok: ok && !interrupted, status, storeId };
  } catch (err) {
    await setSearch(sql, searchId, 'failed').catch(() => {});
    throw err;
  }
}
