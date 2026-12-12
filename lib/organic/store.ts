import { getDb } from '@/lib/db';
import { ensureOrganicSchema } from './migrate';
import type { Account, OrganicData, Platform, Post, Profile, StoredPost, Confidence, MatchKind } from './types';

export const RUN_LOCK_MINUTES = 10;

const toNum = (v: unknown): number | null => (v == null ? null : Number(v));

/**
 * Claims the per-app run slot. Returns false when a run started less than RUN_LOCK_MINUTES ago
 * (running or finished), so duplicate requests do nothing.
 */
export async function startRun(storeId: string): Promise<boolean> {
  await ensureOrganicSchema();
  const rows = await getDb()`
    insert into organic_runs (store_id, status, started_at, finished_at, note)
    values (${storeId}, 'running', now(), null, null)
    on conflict (store_id) do update
      set status = 'running', started_at = now(), finished_at = null, note = null
      where organic_runs.started_at < now() - make_interval(mins => ${RUN_LOCK_MINUTES})
    returning store_id`;
  return rows.length > 0;
}

export async function finishRun(storeId: string, status: 'done' | 'empty' | 'failed', note: string | null) {
  await getDb()`
    update organic_runs set status = ${status}, finished_at = now(), note = ${note} where store_id = ${storeId}`;
}

export async function saveAccount(
  storeId: string,
  platform: Platform,
  p: Profile,
  meta: { match: MatchKind | null; confidence: Confidence | null; isBrand: boolean },
) {
  await getDb()`
    insert into organic_accounts (store_id, platform, handle, display_name, avatar_url, followers, posts_count, match, confidence, is_brand, fetched_at)
    values (${storeId}, ${platform}, ${p.handle}, ${p.displayName}, ${p.avatarUrl}, ${p.followers}, ${p.postsCount},
            ${meta.match}, ${meta.confidence}, ${meta.isBrand}, now())
    on conflict (store_id, platform, handle) do update set
      display_name = excluded.display_name, avatar_url = excluded.avatar_url, followers = excluded.followers,
      posts_count = excluded.posts_count, match = excluded.match, confidence = excluded.confidence,
      is_brand = excluded.is_brand, fetched_at = now()`;
}

export async function savePosts(storeId: string, posts: Post[], isBrand: boolean) {
  const sql = getDb();
  for (const p of posts) {
    await sql`
      insert into organic_posts (platform, post_id, store_id, handle, is_brand, url, thumbnail_url, caption,
                                 views, likes, comments, shares, posted_at, raw)
      values (${p.platform}, ${p.postId}, ${storeId}, ${p.handle}, ${isBrand}, ${p.url}, ${p.thumbnailUrl}, ${p.caption},
              ${p.views}, ${p.likes}, ${p.comments}, ${p.shares}, ${p.postedAt}, ${sql.json(p.raw as never)})
      on conflict (platform, post_id) do update set
        store_id = excluded.store_id, handle = excluded.handle, is_brand = excluded.is_brand, url = excluded.url,
        thumbnail_url = excluded.thumbnail_url, caption = excluded.caption, views = excluded.views, likes = excluded.likes,
        comments = excluded.comments, shares = excluded.shares, posted_at = excluded.posted_at, raw = excluded.raw,
        last_seen_at = now()`;
    await sql`
      insert into organic_post_snapshots (platform, post_id, day, views, likes, comments, shares)
      values (${p.platform}, ${p.postId}, current_date, ${p.views}, ${p.likes}, ${p.comments}, ${p.shares})
      on conflict (platform, post_id, day) do update set
        views = excluded.views, likes = excluded.likes, comments = excluded.comments, shares = excluded.shares`;
  }
}

export async function getOrganic(storeId: string): Promise<OrganicData> {
  await ensureOrganicSchema();
  const sql = getDb();
  const [accounts, posts, runs] = await Promise.all([
    sql`select * from organic_accounts where store_id = ${storeId} order by is_brand desc, followers desc nulls last`,
    sql`select * from organic_posts where store_id = ${storeId} order by views desc nulls last limit 400`,
    sql`select status, started_at, finished_at, note from organic_runs where store_id = ${storeId}`,
  ]);
  return {
    accounts: accounts.map((r): Account => ({
      platform: r.platform as Platform,
      handle: r.handle,
      displayName: r.display_name,
      bio: null,
      avatarUrl: r.avatar_url,
      externalUrl: null,
      followers: toNum(r.followers),
      postsCount: toNum(r.posts_count),
      match: (r.match ?? 'name') as MatchKind,
      confidence: (r.confidence ?? 'low') as Confidence,
      isBrand: r.is_brand,
      fetchedAt: r.fetched_at,
    })),
    posts: posts.map((r): StoredPost => ({
      platform: r.platform as Platform,
      postId: r.post_id,
      handle: r.handle,
      isBrand: r.is_brand,
      url: r.url,
      thumbnailUrl: r.thumbnail_url,
      caption: r.caption,
      views: toNum(r.views),
      likes: toNum(r.likes),
      comments: toNum(r.comments),
      shares: toNum(r.shares),
      postedAt: r.posted_at,
      raw: null,
    })),
    lastRun: runs[0]
      ? { status: runs[0].status, startedAt: runs[0].started_at, finishedAt: runs[0].finished_at, note: runs[0].note }
      : null,
  };
}
