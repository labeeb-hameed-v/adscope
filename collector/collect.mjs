// Adscope Meta collector CLI. Every search and every ad is stored in Postgres (DATABASE_URL).
// The always-on worker (worker/server.mjs) uses the same jobs; this CLI is for pre-loading demo apps locally.
//
//   node collector/collect.mjs --search "Cal AI"        # find the app, discover its pages, collect
//   node collector/collect.mjs --app 6480417616          # same, by App Store id
//   node collector/collect.mjs --page 311353912066626    # one Facebook page
//   node collector/collect.mjs --refresh-all             # active-only refresh of every known page
// Options: --search-id <id> (row created by the site), --max-requests <n>, --concurrency <n>,
//          --full (re-collect full history), --force (ignore the "collected <24h ago" skip)
import { chromium } from 'playwright';
import { newContext } from './meta.mjs';
import { connect, migrate } from './store.mjs';
import { lookupApp, collectApp, collectPage } from './jobs.mjs';

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const opt = (name, dflt) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : dflt; };
const maxRequests = Number(opt('max-requests', 200));
const concurrency = Number(opt('concurrency', 3));
const full = flag('full');
const force = flag('force') || full;

/** Run tasks with a small pool of parallel tabs. */
async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx]); }
  }));
  return out;
}

const sql = connect();
await migrate(sql);
const browser = await chromium.launch({ headless: true });
const searchIdArg = opt('search-id') ? Number(opt('search-id')) : null;
let exitCode = 0;
try {
  if (flag('refresh-all')) {
    const pages = await sql`select page_id from fb_pages p where exists (select 1 from app_pages ap where ap.page_id = p.page_id)
      order by last_collected_at nulls first`;
    await pool(pages.map((p) => p.page_id), concurrency, async (pageId) => {
      const ctx = await newContext(browser);
      try { return await collectPage(sql, ctx, pageId, { force, full, maxRequests }); } finally { await ctx.close(); }
    });
  } else if (opt('page')) {
    const ctx = await newContext(browser);
    try {
      const r = await collectPage(sql, ctx, opt('page'), { searchId: searchIdArg, force: true, full, maxRequests });
      if (r.status !== 'ok') exitCode = 2;
    } finally { await ctx.close(); }
  } else if (opt('app') || opt('search')) {
    let storeId = opt('app');
    if (!storeId) {
      const app = await lookupApp(sql, { term: opt('search') });
      if (!app) throw new Error('App not found on the App Store');
      storeId = app.store_id;
    }
    let searchId = searchIdArg;
    if (!searchId) {
      [{ id: searchId }] = await sql`insert into searches (query, store_id) values (${opt('app') ?? opt('search')}, null) returning id`;
    }
    const r = await collectApp(sql, browser, { storeId, searchId, force, full, maxRequests });
    if (!r.ok) exitCode = 2;
  } else {
    console.error('Pass --search <name>, --app <store id>, --page <page id> or --refresh-all');
    exitCode = 1;
  }
} finally {
  await browser.close();
  await sql.end();
}
process.exitCode = exitCode;
