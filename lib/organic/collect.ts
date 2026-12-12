import { getDb } from '@/lib/db';
import { monidRun, monidConfigured, type MonidResult } from './monid';
import { normalizePosts, normalizeProfile } from './normalize';
import { fetchWebsiteHandles, mentionsApp, resolveAccount, shortName, type Resolved } from './resolve';
import { finishRun, saveAccount, savePosts, startRun } from './store';
import type { Platform, Post, Profile } from './types';

// All Monid "sft" endpoints are free (shared quota: 50/hour, 200/day per workspace).
const EP = {
  tiktokProfile: '/free/tiktok/profile',
  tiktokVideos: '/free/tiktok/videos',
  tiktokSearch: '/free/tiktok/search',
  instagramProfile: '/free/instagram/profile',
  instagramPosts: '/free/instagram/posts',
} as const;

export interface CollectSummary {
  skipped?: 'locked' | 'not_configured' | 'no_app';
  accounts: number;
  brandPosts: number;
  creatorPosts: number;
  monidRuns: number;
}

const MAX_CREATOR_POSTS = 40;

/**
 * Collects the app's TikTok + Instagram presence. At most 8 Monid runs:
 * 2 profile probes + 1 post list per platform (6), 1 TikTok keyword search, 1 creator profile.
 */
export async function collectOrganic(storeId: string): Promise<CollectSummary> {
  const summary: CollectSummary = { accounts: 0, brandPosts: 0, creatorPosts: 0, monidRuns: 0 };
  if (!monidConfigured()) return { ...summary, skipped: 'not_configured' };

  const [app] = await getDb()`select name, developer, website from apps where store_id = ${storeId}`;
  if (!app) return { ...summary, skipped: 'no_app' };
  if (!(await startRun(storeId))) return { ...summary, skipped: 'locked' };

  const run = async <T>(endpoint: string, body: Record<string, unknown>, timeoutMs?: number): Promise<MonidResult<T>> => {
    summary.monidRuns++;
    return monidRun<T>(endpoint, body, { timeoutMs });
  };
  const probe = (platform: Platform) => async (handle: string): Promise<Profile | null> => {
    const r = await run<unknown>(platform === 'tiktok' ? EP.tiktokProfile : EP.instagramProfile, { handle });
    return r.ok ? normalizeProfile(r.data) : null;
  };

  try {
    const site = await fetchWebsiteHandles(app.website);
    const ctx = { storeId, appName: app.name as string, website: app.website as string | null };
    const [tt, ig] = await Promise.all([
      resolveAccount({ platform: 'tiktok', websiteHandles: site.tiktok, extraHandles: site.instagram, ctx, fetchProfile: probe('tiktok') }),
      resolveAccount({ platform: 'instagram', websiteHandles: site.instagram, extraHandles: site.tiktok, ctx, fetchProfile: probe('instagram') }),
    ]);

    const brand: { platform: Platform; resolved: Resolved }[] = [];
    if (tt) brand.push({ platform: 'tiktok', resolved: tt });
    if (ig) brand.push({ platform: 'instagram', resolved: ig });

    // Instagram posts can take ~40s, so everything runs concurrently.
    const brandPosts = brand.map(async ({ platform, resolved }) => {
      const r =
        platform === 'tiktok'
          ? await run<unknown>(EP.tiktokVideos, { handle: resolved.profile.handle, limit: 10 })
          : await run<unknown>(EP.instagramPosts, { handle: resolved.profile.handle, limit: 30 }, 55_000);
      return r.ok ? normalizePosts(platform, r.data) : [];
    });
    const search = run<unknown>(EP.tiktokSearch, { query: shortName(app.name), limit: 20 });

    const [brandResults, searchResult] = await Promise.all([Promise.all(brandPosts), search]);

    for (const [i, { platform, resolved }] of brand.entries()) {
      await saveAccount(storeId, platform, resolved.profile, { match: resolved.match, confidence: resolved.confidence, isBrand: true });
      await savePosts(storeId, brandResults[i], true);
      summary.accounts++;
      summary.brandPosts += brandResults[i].length;
    }

    const brandHandles = brand.map((b) => b.resolved.profile.handle.toLowerCase());
    const creators = searchResult.ok ? selectCreatorPosts(normalizePosts('tiktok', searchResult.data), app.name, brandHandles) : [];
    await savePosts(storeId, creators, false);
    summary.creatorPosts = creators.length;

    // Spare run: followers for the top creator, so the card is not empty.
    const top = creators[0];
    if (top) {
      const p = await probe('tiktok')(top.handle);
      if (p) await saveAccount(storeId, 'tiktok', p, { match: null, confidence: null, isBrand: false });
    }

    const found = summary.brandPosts + summary.creatorPosts > 0 || summary.accounts > 0;
    await finishRun(storeId, found ? 'done' : 'empty', found ? null : 'No accounts or posts found');
  } catch (err) {
    await finishRun(storeId, 'failed', err instanceof Error ? err.message.slice(0, 300) : 'unknown error').catch(() => {});
    throw err;
  }
  return summary;
}

/** Search hits written by someone other than the brand whose caption talks about the app. */
export function selectCreatorPosts(posts: Post[], appName: string, brandHandles: string[]): Post[] {
  const brand = new Set(brandHandles.map((h) => h.toLowerCase()));
  return posts
    .filter((p) => !brand.has(p.handle.toLowerCase()) && mentionsApp(p.caption, appName, brandHandles))
    .sort((a, b) => (b.views ?? -1) - (a.views ?? -1))
    .slice(0, MAX_CREATOR_POSTS);
}
