// Meta Ad Library fetching inside a plain headless Chromium (no stealth).
// The page is loaded normally; if Meta shows a captcha or login wall we stop and report it.
// After the page loads, we page through results with the same request the page itself
// makes (10 ads per request is Meta's cap), carrying the cursor forward.

export function libraryUrl({ pageId, query, activeOnly = false, country = 'ALL' }) {
  const base = 'https://www.facebook.com/ads/library/';
  const common = `active_status=${activeOnly ? 'active' : 'all'}&ad_type=all&country=${country}&media_type=all`;
  return pageId
    ? `${base}?${common}&view_all_page_id=${pageId}&search_type=page`
    : `${base}?${common}&q=${encodeURIComponent(query)}&search_type=keyword_unordered`;
}

function findAll(o, key, acc = []) {
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (k === key) acc.push(o); findAll(v, key, acc); }
  return acc;
}

/** Pull ads, total and page_info out of any Ad Library JSON blob. */
export function extract(json) {
  const ads = findAll(json, 'ad_archive_id').filter((a) => a.snapshot);
  const conn = findAll(json, 'search_results_connection')[0]?.search_results_connection;
  return { ads, total: conn?.count ?? null, pageInfo: conn?.page_info ?? null };
}

export async function newContext(browser) {
  const context = await browser.newContext({ locale: 'en-US' });
  // Only the JSON matters: skip images, video and fonts.
  await context.route('**/*', (route) =>
    ['image', 'media', 'font'].includes(route.request().resourceType()) ? route.abort() : route.continue());
  return context;
}

/**
 * Collect ads for one Ad Library URL.
 * @param {{ maxRequests?: number, firstPageOnly?: boolean, shouldStop?: () => boolean,
 *   onBatch?: (ads: any[]) => Promise<void>|void }} opts
 *   firstPageOnly: read the first page (and Meta's reported total) without paginating.
 *   shouldStop: checked between pagination requests (graceful shutdown).
 */
export async function collect(context, url, { maxRequests = 200, firstPageOnly = false, shouldStop, onBatch } = {}) {
  const started = Date.now();
  const page = await context.newPage();
  const seen = new Map();
  const log = [];
  let total = null, pageInfo = null, requests = 0, status = 'ok', stopReason = null, method = 'replay';

  const add = async (ads) => {
    const fresh = ads.filter((a) => !seen.has(a.ad_archive_id));
    for (const a of ads) seen.set(a.ad_archive_id, a);
    if (fresh.length && onBatch) await onBatch(fresh);
    return fresh.length;
  };

  try {
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    log.push({ step: 'goto', http: res?.status() });
    // Meta's automatic JS check reloads the page by itself; wait for real content.
    // The check reloads the page, which cancels a pending wait, so keep waiting until the deadline.
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const ready = await page.waitForFunction(() => document.documentElement.innerHTML.includes('ad_archive_id')
        || /security check|captcha|no ads match/i.test(document.body?.innerText ?? '') || location.pathname.includes('/login'),
      null, { timeout: Math.max(1000, deadline - Date.now()) }).then(() => true, () => false);
      if (ready) break;
      await page.waitForTimeout(500);
    }

    const visible = await page.evaluate(() => document.body?.innerText ?? '');
    if (page.url().includes('/login')) status = 'login_wall';
    else if (/checkpoint|captcha/i.test(page.url()) || /security check|confirm you.?re (a )?human|captcha/i.test(visible)) status = 'captcha';

    if (status === 'ok') {
      const html = await page.content();
      for (const m of html.matchAll(/<script type="application\/json"[^>]*>([\s\S]*?)<\/script>/g)) {
        if (!m[1].includes('ad_archive_id')) continue;
        try {
          const x = extract(JSON.parse(m[1]));
          await add(x.ads);
          total = x.total ?? total; pageInfo = x.pageInfo ?? pageInfo;
        } catch { /* not JSON */ }
      }
      if (seen.size === 0) status = /no ads match|0 results/i.test(visible) ? 'ok' : (html.includes('__rd_verify') ? 'challenge_not_passed' : 'no_ads_found');
      if (seen.size === 0 && status === 'ok') stopReason = 'empty';
    }

    if (status === 'ok' && firstPageOnly && !stopReason) stopReason = 'first_page';

    if (status === 'ok' && !firstPageOnly && pageInfo?.has_next_page) {
      // Learn the page's own pagination request by scrolling once (retry: the first scroll often doesn't fire).
      const isPag = (r) => (r.postData() ?? '').includes('AdLibrarySearchPaginationQuery');
      let template = null;
      for (let attempt = 1; attempt <= 3 && !template; attempt++) {
        const wait = page.waitForRequest(isPag, { timeout: 5000 * attempt }).catch(() => null);
        await page.evaluate(() => window.scrollBy(0, -800));
        await page.waitForTimeout(100);
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        template = await wait;
      }
      if (!template) { stopReason = 'no_pagination_request'; }
      else {
        const body = template.postData();
        // Send the same request headers the page itself sent (e.g. its x-fb-lsd / x-asbd-id).
        const sent = template.headers();
        const headers = Object.fromEntries(Object.entries(sent).filter(([k]) => k === 'content-type' || k.startsWith('x-')));
        let cursor = pageInfo.end_cursor;
        // The scroll above already asked for the next page; wait for it so the cursor is current.
        const firstPag = await template.response().catch(() => null);
        if (firstPag) {
          try {
            const x = extract(JSON.parse((await firstPag.text()).split('\n')[0]));
            await add(x.ads); requests++;
            pageInfo = x.pageInfo ?? pageInfo; cursor = pageInfo?.end_cursor ?? cursor;
          } catch { /* fall through to replay from the embedded cursor */ }
        }
        while (pageInfo?.has_next_page && requests < maxRequests) {
          if (shouldStop?.()) { stopReason = 'shutdown'; break; }
          const r = await page.evaluate(async ({ body, cursor, headers }) => {
            const params = new URLSearchParams(body);
            const v = JSON.parse(params.get('variables'));
            v.cursor = cursor;
            params.set('variables', JSON.stringify(v));
            const res = await fetch('/api/graphql/', {
              method: 'POST', credentials: 'include',
              headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: params.toString(),
            });
            return { http: res.status, text: await res.text() };
          }, { body, cursor, headers });
          requests++;
          let x;
          try { x = extract(JSON.parse(r.text.split('\n')[0])); } catch { x = null; }
          if (!x || r.http !== 200 || !x.pageInfo) {
            log.push({ step: 'replay_failed', http: r.http, head: r.text.slice(0, 300) });
            // Meta is throttling us: stop, don't keep asking. The next run resumes.
            if (/rate limit/i.test(r.text)) { stopReason = 'rate_limited'; break; }
            method = 'scroll_fallback';
            break;
          }
          await add(x.ads);
          pageInfo = x.pageInfo; cursor = pageInfo.end_cursor;
          await page.waitForTimeout(150 + Math.random() * 200); // short polite pause
        }
      }
    }
    if (status === 'ok' && method === 'scroll_fallback' && !stopReason) {
      // Replay was refused: page through the normal way, by scrolling, with retries.
      const isPagRes = (r) => (r.request().postData() ?? '').includes('AdLibrarySearchPaginationQuery');
      page.on('response', async (res) => {
        if (!isPagRes(res)) return;
        try {
          const text = await res.text();
          if (/rate limit/i.test(text)) { rateLimited = true; return; }
          const x = extract(JSON.parse(text.split('\n')[0])); await add(x.ads); pageInfo = x.pageInfo ?? pageInfo;
        } catch {}
      });
      let rateLimited = false;
      while (pageInfo?.has_next_page && requests < maxRequests) {
        if (rateLimited) { stopReason = 'rate_limited'; break; }
        if (shouldStop?.()) { stopReason = 'shutdown'; break; }
        let got = false;
        for (let attempt = 1; attempt <= 3 && !got; attempt++) {
          const wait = page.waitForResponse(isPagRes, { timeout: 5000 * attempt }).then(() => true, () => false);
          await page.evaluate(() => window.scrollBy(0, -800));
          await page.waitForTimeout(100);
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
          got = await wait;
        }
        if (!got) { stopReason = 'scroll_no_response'; break; }
        requests++;
        await page.waitForTimeout(600); // let the handler parse before checking has_next_page
      }
    }
    if (status === 'ok' && !stopReason) stopReason = pageInfo?.has_next_page ? 'max_requests' : 'all_collected';
  } catch (e) {
    status = 'error';
    log.push({ step: 'error', message: String(e?.message ?? e).slice(0, 300) });
  } finally {
    await page.close();
  }

  return {
    status, stopReason, method, url, totalReported: total, collected: seen.size, requests,
    seconds: Math.round((Date.now() - started) / 1000), log, ads: [...seen.values()],
  };
}

const STORE_ID_RE = /(?:apps\.apple\.com|itunes\.apple\.com)\/(?:[a-z]{2}\/)?(?:app\/)?(?:[^/?#]+\/)?id(\d{6,12})|app\.appsflyer\.com\/id(\d{6,12})/i;

/** App Store id an ad points to, unwrapping tracking links (AppsFlyer, Adjust, Singular…). */
export function storeIdFromAd(ad) {
  const s = ad.snapshot ?? {};
  const urls = [s.link_url, ...(s.cards ?? []).map((c) => c.link_url)].filter(Boolean);
  for (let u of urls) {
    for (let i = 0; i < 3; i++) {
      const m = u.match(STORE_ID_RE);
      if (m) return m[1] ?? m[2];
      try { const d = decodeURIComponent(u); if (d === u) break; u = d; } catch { break; }
    }
  }
  return null;
}
