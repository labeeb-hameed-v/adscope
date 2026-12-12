// Postgres persistence (Neon in production, any Postgres locally). Uses DATABASE_URL.
import postgres from 'postgres';
import { readFile } from 'node:fs/promises';
import { storeIdFromAd } from './meta.mjs';

export function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const local = /localhost|127\.0\.0\.1/.test(url);
  return postgres(url, { ssl: local ? false : 'require', max: 5, onnotice: () => {} });
}

export async function migrate(sql) {
  const ddl = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
  await sql.unsafe(ddl);
}

const ts = (unix) => (unix ? new Date(unix * 1000) : null);

function adRow(a) {
  const s = a.snapshot ?? {};
  const video = s.videos?.[0] ?? s.cards?.find((c) => c.video_hd_url || c.video_sd_url);
  const image = s.images?.[0] ?? s.cards?.find((c) => c.original_image_url || c.resized_image_url);
  return {
    ad_archive_id: String(a.ad_archive_id),
    page_id: String(a.page_id),
    store_id: storeIdFromAd(a),
    collation_id: a.collation_id ? String(a.collation_id) : null,
    collation_count: a.collation_count ?? null,
    is_active: a.is_active ?? null,
    start_date: ts(a.start_date),
    end_date: ts(a.end_date),
    platforms: a.publisher_platform ?? [],
    display_format: s.display_format ?? null,
    body: s.body?.text ?? null,
    title: s.title ?? null,
    cta_text: s.cta_text ?? null,
    link_url: s.link_url ?? null,
    thumbnail_url: video?.video_preview_image_url ?? image?.resized_image_url ?? image?.original_image_url ?? null,
    video_url: video?.video_hd_url ?? video?.video_sd_url ?? null,
    raw: a,
  };
}

/** Upsert pages + ads + today's snapshots. Returns how many ads were new. */
export async function saveAds(sql, ads) {
  if (!ads.length) return 0;
  const rows = ads.map(adRow);
  const pages = new Map();
  for (const a of ads) {
    const s = a.snapshot ?? {};
    pages.set(String(a.page_id), { page_id: String(a.page_id), name: a.page_name ?? s.page_name ?? null,
      profile_uri: s.page_profile_uri ?? null, like_count: s.page_like_count ?? null });
  }
  // Ads may point at apps we have not looked up yet; create placeholder app rows so the link holds.
  const storeIds = [...new Set(rows.map((r) => r.store_id).filter(Boolean))];
  return sql.begin(async (tx) => {
    await tx`insert into fb_pages ${tx([...pages.values()])}
      on conflict (page_id) do update set name = coalesce(excluded.name, fb_pages.name),
        profile_uri = coalesce(excluded.profile_uri, fb_pages.profile_uri),
        like_count = coalesce(excluded.like_count, fb_pages.like_count)`;
    if (storeIds.length) {
      await tx`insert into apps ${tx(storeIds.map((id) => ({ store_id: id, name: `App ${id}` })))}
        on conflict (store_id) do nothing`;
    }
    const inserted = await tx`insert into ads ${tx(rows.map((r) => ({ ...r, raw: tx.json(r.raw) })))}
      on conflict (ad_archive_id) do update set
        is_active = excluded.is_active, end_date = excluded.end_date,
        collation_id = excluded.collation_id, collation_count = excluded.collation_count,
        platforms = excluded.platforms, store_id = coalesce(excluded.store_id, ads.store_id),
        thumbnail_url = coalesce(excluded.thumbnail_url, ads.thumbnail_url),
        video_url = coalesce(excluded.video_url, ads.video_url),
        raw = excluded.raw, last_seen_at = now()
      returning (xmax = 0) as is_new`;
    await tx`insert into ad_snapshots ${tx(rows.map((r) => ({ ad_archive_id: r.ad_archive_id,
      day: new Date().toISOString().slice(0, 10), is_active: r.is_active, collation_count: r.collation_count })))}
      on conflict (ad_archive_id, day) do update set is_active = excluded.is_active,
        collation_count = excluded.collation_count`;
    return inserted.filter((r) => r.is_new).length;
  });
}

/** After an active-only refresh: ads we had as active but did not see again have stopped. */
export async function markStopped(sql, pageId, stillActiveIds) {
  const rows = await sql`update ads set is_active = false, end_date = coalesce(end_date, now())
    where page_id = ${pageId} and is_active = true
      and not (ad_archive_id = any(${stillActiveIds}))
    returning ad_archive_id`;
  if (rows.length) {
    await sql`insert into ad_snapshots ${sql(rows.map((r) => ({ ad_archive_id: r.ad_archive_id,
      day: new Date().toISOString().slice(0, 10), is_active: false, collation_count: null })))}
      on conflict (ad_archive_id, day) do update set is_active = false`;
  }
  return rows.length;
}

export async function linkAppPages(sql, storeId, pageCounts) {
  for (const [pageId, n] of pageCounts) {
    await sql`insert into app_pages (store_id, page_id, matched_ads) values (${storeId}, ${pageId}, ${n})
      on conflict (store_id, page_id) do update set matched_ads = greatest(app_pages.matched_ads, excluded.matched_ads)`;
  }
}

export async function recordRun(sql, run) {
  const [{ id }] = await sql`insert into collection_runs ${sql({
    search_id: run.searchId ?? null, page_id: run.pageId ?? null, query: run.query ?? null,
    mode: run.mode, status: run.status, stop_reason: run.stopReason ?? null,
    total_reported: run.totalReported ?? null, collected: run.collected ?? null, new_ads: run.newAds ?? null,
    requests: run.requests ?? null, seconds: run.seconds ?? null, error: run.error ?? null,
    diagnostics: sql.json(run.log ?? []), source: process.env.WORKER_SECRET ? 'worker' : 'local',
  })} returning id`;
  return id;
}

/** Store Meta's own counts for a page. A null count leaves the stored value untouched. */
export async function saveMetaCounts(sql, pageId, { activeTotal = null, allTotal = null }) {
  if (activeTotal == null && allTotal == null) return;
  await sql`update fb_pages set meta_active_total = coalesce(${activeTotal}, meta_active_total),
    meta_all_total = coalesce(${allTotal}, meta_all_total), meta_counts_at = now() where page_id = ${pageId}`;
}

export async function upsertApp(sql, row) {
  await sql`insert into apps ${sql(row)} on conflict (store_id) do update set name = excluded.name,
    developer = excluded.developer, icon_url = excluded.icon_url, store_url = excluded.store_url,
    website = excluded.website, rating = excluded.rating, rating_count = excluded.rating_count,
    price_label = excluded.price_label, category = excluded.category, released_at = excluded.released_at,
    updated_at_store = excluded.updated_at_store, updated_at = now()`;
}

export async function setSearch(sql, searchIds, status, storeId = null) {
  const ids = [searchIds].flat().filter((id) => id != null);
  if (!ids.length) return;
  await sql`update searches set status = ${status}, store_id = coalesce(${storeId}, store_id) where id = any(${sql.array(ids, 20)})`;
}
