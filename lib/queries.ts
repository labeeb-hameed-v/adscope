import type { Row } from 'postgres';
import { getDb } from './db';
import { lookupApp } from './appstore';
import { dispatchCollection, type DispatchResult } from './worker';
import { sumPageCounts, type Ad, type MetaCounts } from './metrics';

export interface AppRow {
  storeId: string;
  name: string;
  developer: string | null;
  iconUrl: string | null;
  rating: number | null;
  ratingCount: number | null;
  priceLabel: string | null;
  category: string | null;
  updatedAtStore: Date | null;
}

export interface AppPage {
  pageId: string;
  name: string | null;
  profileUri: string | null;
  lastCollectedAt: Date | null;
}

export interface AdRow extends Ad {
  linkUrl: string | null;
}

export interface RunInfo {
  status: string;
  stopReason: string | null;
}

export interface StatusInfo {
  adsCount: number;
  searchStatus: string | null;
  lastRun: RunInfo | null;
}

function toAppRow(r: Row): AppRow {
  return {
    storeId: r.store_id,
    name: r.name,
    developer: r.developer,
    iconUrl: r.icon_url,
    rating: r.rating == null ? null : Number(r.rating),
    ratingCount: r.rating_count,
    priceLabel: r.price_label,
    category: r.category,
    updatedAtStore: r.updated_at_store,
  };
}

export async function getApp(storeId: string): Promise<AppRow | null> {
  const sql = getDb();
  const [r] = await sql`
    select store_id, name, developer, icon_url, rating, rating_count, price_label, category, updated_at_store
    from apps where store_id = ${storeId}`;
  return r ? toAppRow(r) : null;
}

/** Returns the app row, inserting it from the iTunes lookup if missing. Null if the id is unknown to Apple. */
export async function ensureApp(storeId: string): Promise<AppRow | null> {
  const existing = await getApp(storeId);
  if (existing) return existing;
  const info = await lookupApp(storeId);
  if (!info) return null;
  const sql = getDb();
  await sql`
    insert into apps (store_id, name, developer, icon_url, store_url, website, rating, rating_count,
                      price_label, category, released_at, updated_at_store)
    values (${info.storeId}, ${info.name}, ${info.developer}, ${info.iconUrl}, ${info.storeUrl}, ${info.website},
            ${info.rating}, ${info.ratingCount}, ${info.priceLabel}, ${info.category}, ${info.releasedAt}, ${info.updatedAtStore})
    on conflict (store_id) do nothing`;
  return {
    storeId: info.storeId, name: info.name, developer: info.developer, iconUrl: info.iconUrl, rating: info.rating,
    ratingCount: info.ratingCount, priceLabel: info.priceLabel, category: info.category, updatedAtStore: info.updatedAtStore,
  };
}

const pageIdsFor = (storeId: string) => getDb()`
  select page_id from app_pages where store_id = ${storeId}
  union select page_id from ads where store_id = ${storeId}`;

export async function getAppPages(storeId: string): Promise<AppPage[]> {
  const sql = getDb();
  const rows = await sql`
    select fp.page_id, fp.name, fp.profile_uri, fp.last_collected_at,
           (select count(*) from ads a where a.page_id = fp.page_id) as ad_count
    from fb_pages fp
    where fp.page_id in (${pageIdsFor(storeId)})
    order by ad_count desc`;
  return rows.map((r) => ({ pageId: r.page_id, name: r.name, profileUri: r.profile_uri, lastCollectedAt: r.last_collected_at }));
}

/** Ads for the app: ads linking to its store id plus ads on its pages (deduped by primary key). */
export async function getAppAds(storeId: string): Promise<AdRow[]> {
  const sql = getDb();
  const rows = await sql`
    select ad_archive_id, page_id, is_active, start_date, end_date, collation_id, collation_count, platforms,
           display_format, body, title, cta_text, link_url, thumbnail_url, video_url
    from ads
    where store_id = ${storeId} or page_id in (select page_id from app_pages where store_id = ${storeId})
    order by start_date asc nulls last`;
  return rows.map((r) => ({
    adArchiveId: r.ad_archive_id,
    pageId: r.page_id,
    isActive: r.is_active,
    startDate: r.start_date,
    endDate: r.end_date,
    collationId: r.collation_id,
    collationCount: r.collation_count,
    platforms: r.platforms,
    displayFormat: r.display_format,
    body: r.body,
    title: r.title,
    ctaText: r.cta_text,
    linkUrl: r.link_url,
    thumbnailUrl: r.thumbnail_url,
    videoUrl: r.video_url,
  }));
}

/**
 * Meta's own counts summed over the app's pages: active total, and all-time total
 * (falling back to the latest collector-reported total for pages without one).
 */
export async function getMetaCounts(storeId: string): Promise<MetaCounts> {
  const sql = getDb();
  const rows = await sql`
    select fp.meta_active_total, fp.meta_all_total,
           (select cr.total_reported from collection_runs cr
            where cr.page_id = fp.page_id and cr.total_reported is not null and cr.mode = 'full'
            order by cr.started_at desc limit 1) as reported_total
    from fb_pages fp
    where fp.page_id in (${pageIdsFor(storeId)})`;
  return sumPageCounts(rows.map((r) => ({
    metaActiveTotal: r.meta_active_total, metaAllTotal: r.meta_all_total, reportedTotal: r.reported_total,
  })));
}

export async function getLatestSearch(storeId: string) {
  const sql = getDb();
  const [r] = await sql`
    select id, status, created_at from searches where store_id = ${storeId} order by created_at desc limit 1`;
  return r ? { id: Number(r.id), status: r.status as string, createdAt: r.created_at as Date } : null;
}

export async function getLatestRun(storeId: string): Promise<RunInfo | null> {
  const sql = getDb();
  const [r] = await sql`
    select status, stop_reason from collection_runs
    where search_id in (select id from searches where store_id = ${storeId})
       or page_id in (${pageIdsFor(storeId)})
    order by started_at desc limit 1`;
  return r ? { status: r.status, stopReason: r.stop_reason } : null;
}

export async function getStatus(storeId: string): Promise<StatusInfo> {
  const sql = getDb();
  const [c] = await sql`
    select count(*)::int as n from ads
    where store_id = ${storeId} or page_id in (select page_id from app_pages where store_id = ${storeId})`;
  const [search, lastRun] = await Promise.all([getLatestSearch(storeId), getLatestRun(storeId)]);
  return { adsCount: c?.n ?? 0, searchStatus: search?.status ?? null, lastRun };
}

const IN_FLIGHT_MS = 10 * 60 * 1000;
const STALE_MS = 24 * 60 * 60 * 1000;

export type CollectionOutcome = DispatchResult | 'fresh' | 'in_flight';

/**
 * Records a search for the app and, if it has no ads or its pages were collected >24h ago,
 * asks the collector worker to collect (unless a search is already pending/collecting from the last 10 min).
 */
export async function recordSearchAndCollect(opts: {
  storeId: string;
  query: string;
  adsCount: number;
  pages: AppPage[];
}): Promise<{ searchId: number; outcome: CollectionOutcome }> {
  const sql = getDb();
  const { storeId, query, adsCount, pages } = opts;
  const now = Date.now();
  const stale = pages.length === 0 || pages.some((p) => !p.lastCollectedAt || now - p.lastCollectedAt.getTime() > STALE_MS);
  const needsCollection = adsCount === 0 || stale;

  const [recent] = await sql`
    select id from searches
    where store_id = ${storeId} and status in ('pending', 'collecting')
      and created_at > now() - make_interval(secs => ${IN_FLIGHT_MS / 1000})
    limit 1`;

  const status = adsCount > 0 ? 'done' : 'pending';
  const [row] = await sql`
    insert into searches (query, store_id, status) values (${query}, ${storeId}, ${status}) returning id`;
  const searchId = Number(row.id);

  if (!needsCollection) return { searchId, outcome: 'fresh' };
  if (recent) return { searchId, outcome: 'in_flight' };

  const outcome = await dispatchCollection(storeId, searchId);
  if (outcome === 'dispatched') await sql`update searches set status = 'collecting' where id = ${searchId} and status = 'pending'`;
  return { searchId, outcome };
}

/** For direct visits to /app/<id>: only creates a search when collection is actually needed and not already running. */
export async function collectIfNeeded(opts: {
  app: AppRow;
  adsCount: number;
  pages: AppPage[];
}): Promise<CollectionOutcome> {
  const sql = getDb();
  const { app, adsCount, pages } = opts;
  const now = Date.now();
  const stale = pages.length === 0 || pages.some((p) => !p.lastCollectedAt || now - p.lastCollectedAt.getTime() > STALE_MS);
  if (adsCount > 0 && !stale) return 'fresh';
  const [recent] = await sql`
    select id from searches
    where store_id = ${app.storeId}
      and created_at > now() - make_interval(secs => ${IN_FLIGHT_MS / 1000})
      and (status in ('pending', 'collecting') or ${adsCount > 0})
    limit 1`;
  if (recent) return 'in_flight';
  const { outcome } = await recordSearchAndCollect({ storeId: app.storeId, query: app.name, adsCount, pages });
  return outcome;
}
