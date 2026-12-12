import { describe, expect, it } from 'vitest';
import { formatCount, formatPercent, formatPerWeek } from './format';
import { computeOrganicKpis, summarizeCreators } from './metrics';
import { normalizePosts, normalizeProfile } from './normalize';
import { extractSocialHandles, mentionsApp, nameCandidates, resolveAccount, scoreProfile, shortName, websiteDomain } from './resolve';
import { interpretRun } from './monid';
import { selectCreatorPosts } from './collect';
import type { Profile, StoredPost } from './types';
import ttProfile from './fixtures/tiktok-profile.json';
import ttVideos from './fixtures/tiktok-videos.json';
import ttSearch from './fixtures/tiktok-search.json';
import igProfile from './fixtures/instagram-profile.json';
import igPosts from './fixtures/instagram-posts.json';

// Fixtures are trimmed real responses from Monid (sft /free/*), fetched for Cal AI (6480417616).

describe('format', () => {
  it('abbreviates counts', () => {
    expect(formatCount(1_234_567)).toBe('1.2M');
    expect(formatCount(4400)).toBe('4.4K');
    expect(formatCount(1000)).toBe('1K');
    expect(formatCount(999)).toBe('999');
    expect(formatCount(999_999)).toBe('1M');
    expect(formatCount(0)).toBe('0');
    expect(formatCount(2_500_000_000)).toBe('2.5B');
  });
  it('shows a dash for missing values', () => {
    expect(formatCount(null)).toBe('—');
    expect(formatCount(undefined)).toBe('—');
    expect(formatCount(NaN)).toBe('—');
    expect(formatPercent(null)).toBe('—');
    expect(formatPerWeek(null)).toBe('—');
  });
  it('formats percents and per-week', () => {
    expect(formatPercent(0.0345)).toBe('3.5%');
    expect(formatPercent(0.25)).toBe('25%');
    expect(formatPerWeek(3.04)).toBe('3');
    expect(formatPerWeek(12.6)).toBe('13');
  });
});

const post = (over: Partial<StoredPost>): StoredPost => ({
  platform: 'tiktok', postId: 'x', handle: 'brand', url: 'u', thumbnailUrl: null, caption: null,
  views: 100, likes: 10, comments: 5, shares: 5, postedAt: new Date('2025-01-08'), raw: null, isBrand: true, ...over,
});

describe('metrics', () => {
  it('computes KPIs over brand posts', () => {
    const k = computeOrganicKpis([
      post({ postId: 'a', views: 100, postedAt: new Date('2025-01-01') }),
      post({ postId: 'b', views: 300, postedAt: new Date('2025-01-15') }),
      post({ postId: 'c', views: 9999, isBrand: false }),
    ]);
    expect(k.totalViews).toBe(400);
    expect(k.avgViews).toBe(200);
    expect(k.postsPerWeek).toBeCloseTo(0.5, 5); // 1 gap over 2 weeks
    expect(k.engagementRate).toBeCloseTo(40 / 400, 5);
  });
  it('returns nulls without data', () => {
    const k = computeOrganicKpis([post({ views: null, postedAt: null })]);
    expect(k.totalViews).toBeNull();
    expect(k.engagementRate).toBeNull();
    expect(k.postsPerWeek).toBeNull();
  });
  it('ranks creators by best post', () => {
    const c = summarizeCreators([
      post({ postId: '1', handle: 'a', isBrand: false, views: 5 }),
      post({ postId: '2', handle: 'b', isBrand: false, views: 50 }),
      post({ postId: '3', handle: 'a', isBrand: false, views: 10 }),
    ]);
    expect(c.map((x) => [x.handle, x.topPost.views, x.posts])).toEqual([['b', 50, 1], ['a', 10, 2]]);
  });
});

describe('normalize (real fixtures)', () => {
  it('parses profiles', () => {
    const t = normalizeProfile(ttProfile)!;
    expect(t.handle).toBe('calai.app');
    expect(t.followers).toBeGreaterThan(1000);
    const i = normalizeProfile(igProfile)!;
    expect(i.externalUrl).toContain('id6480417616');
    expect(normalizeProfile(null)).toBeNull();
    expect(normalizeProfile({ handle: 'x', followers: '5' })!.followers).toBeNull();
  });
  it('parses TikTok videos with real counts', () => {
    const posts = normalizePosts('tiktok', ttVideos);
    expect(posts.length).toBeGreaterThan(0);
    expect(posts[0]).toMatchObject({ platform: 'tiktok', handle: 'calai.app' });
    expect(posts[0].views).toBeGreaterThan(0);
    expect(posts[0].postedAt).toBeInstanceOf(Date);
  });
  it('parses Instagram posts (no shares)', () => {
    const posts = normalizePosts('instagram', igPosts);
    expect(posts[0].url).toContain('instagram.com');
    expect(posts[0].shares).toBeNull();
  });
  it('skips malformed items', () => {
    expect(normalizePosts('tiktok', { videos: [{ id: '1' }, null, 'x'] })).toEqual([]);
    expect(normalizePosts('tiktok', undefined)).toEqual([]);
  });
});

describe('resolve', () => {
  it('extracts social handles and ignores post/reel links', () => {
    const html = `<a href="https://www.instagram.com/calai.app/">ig</a><a href="https://instagram.com/reel/DDNnKQGSLe4/">r</a>
      <a href='https://tiktok.com/@getcalai'>tt</a> https://www.instagram.com/p/abc/ instagram.com/explore`;
    expect(extractSocialHandles(html)).toEqual({ tiktok: ['getcalai'], instagram: ['calai.app'] });
  });
  it('derives names and domains', () => {
    expect(shortName('Cal AI - Calorie Tracker')).toBe('Cal AI');
    expect(shortName('Notion: Notes')).toBe('Notion');
    expect(nameCandidates('Cal AI - Calorie Tracker')[0]).toBe('calai');
    expect(websiteDomain('https://www.calai.app/')).toBe('calai.app');
    expect(websiteDomain(null)).toBeNull();
  });

  const ctx = { storeId: '6480417616', appName: 'Cal AI - Calorie Tracker', website: 'https://www.calai.app/' };
  const prof = (over: Partial<Profile>): Profile => ({
    handle: 'h', displayName: null, bio: null, followers: 1, postsCount: 5, avatarUrl: null, externalUrl: null, ...over,
  });

  it('scores website, bio link and name matches', () => {
    expect(scoreProfile(prof({}), { ...ctx, fromWebsite: true })).toEqual({ match: 'website', confidence: 'high' });
    expect(scoreProfile(prof({ externalUrl: 'https://apps.apple.com/app/id6480417616' }), { ...ctx, fromWebsite: false }))
      .toEqual({ match: 'bio_link', confidence: 'high' });
    expect(scoreProfile(prof({ bio: 'try us at calai.app' }), { ...ctx, fromWebsite: false })?.match).toBe('bio_link');
    expect(scoreProfile(prof({ displayName: 'Cal AI' }), { ...ctx, fromWebsite: false })).toEqual({ match: 'name', confidence: 'medium' });
    expect(scoreProfile(prof({ displayName: 'Cal AI Fans' }), { ...ctx, fromWebsite: false })).toEqual({ match: 'name', confidence: 'low' });
  });
  it('rejects an unrelated account that merely shares the guessed handle', () => {
    expect(scoreProfile(prof({ handle: 'calai', displayName: 'Lai Calvo' }), { ...ctx, fromWebsite: false })).toBeNull();
  });

  it('falls through a missing website handle to the next candidate within the probe budget', async () => {
    const probed: string[] = [];
    const r = await resolveAccount({
      platform: 'tiktok', websiteHandles: ['getcalai'], extraHandles: ['calai.app'], ctx,
      fetchProfile: async (h) => { probed.push(h); return h === 'calai.app' ? prof({ handle: h, displayName: 'Cal AI' }) : null; },
    });
    expect(probed).toEqual(['getcalai', 'calai.app']);
    expect(r?.match).toBe('name');
  });
  it('respects maxProbes and returns null when nothing verifies', async () => {
    let calls = 0;
    const r = await resolveAccount({
      platform: 'instagram', websiteHandles: [], extraHandles: [], ctx,
      fetchProfile: async (h) => { calls++; return prof({ handle: h, displayName: 'Someone Else' }); },
    });
    expect(r).toBeNull();
    expect(calls).toBe(2);
  });

  it('detects app mentions in captions', () => {
    expect(mentionsApp('Cal AI hit $30M', 'Cal AI - Calorie Tracker', [])).toBe(true);
    expect(mentionsApp('using cal.ai every day', 'Cal AI - Calorie Tracker', [])).toBe(true);
    expect(mentionsApp('so social ai tools', 'Cal AI - Calorie Tracker', [])).toBe(false);
    expect(mentionsApp('#calai review', 'Cal AI', [])).toBe(true);
    expect(mentionsApp('thanks @calai.app', 'Other', ['calai.app'])).toBe(true);
    expect(mentionsApp(null, 'Cal AI', [])).toBe(false);
  });
  it('keeps creator posts that mention the app, drops brand and unrelated posts', () => {
    const search = normalizePosts('tiktok', ttSearch);
    const kept = selectCreatorPosts(search, 'Cal AI - Calorie Tracker', ['calai.app']);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.every((p) => mentionsApp(p.caption, 'Cal AI', ['calai.app']))).toBe(true);
    expect(kept.every((p) => p.handle !== 'calai.app')).toBe(true);
    const views = kept.map((p) => p.views ?? -1);
    expect(views).toEqual([...views].sort((a, b) => b - a));
  });
});

describe('monid interpretRun', () => {
  it('maps outcomes to typed results', () => {
    expect(interpretRun(200, { runId: 'r', status: 'COMPLETED', output: { a: 1 } })).toEqual({ ok: true, data: { a: 1 }, runId: 'r' });
    expect(interpretRun(200, { status: 'COMPLETED', output: null, providerResponse: { httpStatus: 404 } })).toMatchObject({ ok: false, error: 'not_found' });
    expect(interpretRun(429, {})).toMatchObject({ error: 'rate_limited' });
    expect(interpretRun(408, {})).toMatchObject({ error: 'timeout' });
    expect(interpretRun(402, { message: 'no balance' })).toMatchObject({ error: 'failed', message: 'no balance' });
    expect(interpretRun(200, { status: 'FAILED' })).toMatchObject({ error: 'failed' });
  });
});
