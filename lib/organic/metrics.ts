import type { StoredPost } from './types';

export interface OrganicKpis {
  totalViews: number | null;
  avgViews: number | null;
  postsPerWeek: number | null;
  engagementRate: number | null;
  postCount: number;
}

const DAY = 86_400_000;

/** KPIs over the brand's latest `limit` posts (across platforms). Missing data stays null. */
export function computeOrganicKpis(posts: StoredPost[], limit = 30): OrganicKpis {
  const latest = [...posts]
    .filter((p) => p.isBrand)
    .sort((a, b) => (b.postedAt?.getTime() ?? 0) - (a.postedAt?.getTime() ?? 0))
    .slice(0, limit);
  const withViews = latest.filter((p) => p.views != null);
  const totalViews = withViews.length ? withViews.reduce((s, p) => s + (p.views ?? 0), 0) : null;
  const avgViews = totalViews != null ? totalViews / withViews.length : null;

  const dates = latest.map((p) => p.postedAt?.getTime()).filter((t): t is number => t != null);
  let postsPerWeek: number | null = null;
  if (dates.length >= 2) {
    const spanDays = Math.max((Math.max(...dates) - Math.min(...dates)) / DAY, 1);
    postsPerWeek = (dates.length - 1) / (spanDays / 7);
  }

  let engagementRate: number | null = null;
  const engaged = withViews.filter((p) => p.views! > 0);
  const viewSum = engaged.reduce((s, p) => s + p.views!, 0);
  if (viewSum > 0) {
    const inter = engaged.reduce((s, p) => s + (p.likes ?? 0) + (p.comments ?? 0) + (p.shares ?? 0), 0);
    engagementRate = inter / viewSum;
  }
  return { totalViews, avgViews, postsPerWeek, engagementRate, postCount: latest.length };
}

export interface CreatorSummary {
  handle: string;
  platform: StoredPost['platform'];
  topPost: StoredPost;
  posts: number;
}

/** One entry per creator (non-brand author), ranked by their best post's views. */
export function summarizeCreators(posts: StoredPost[]): CreatorSummary[] {
  const byCreator = new Map<string, StoredPost[]>();
  for (const p of posts) {
    if (p.isBrand) continue;
    const key = `${p.platform}:${p.handle.toLowerCase()}`;
    byCreator.set(key, [...(byCreator.get(key) ?? []), p]);
  }
  return [...byCreator.values()]
    .map((list) => {
      const topPost = list.reduce((a, b) => ((b.views ?? -1) > (a.views ?? -1) ? b : a));
      return { handle: topPost.handle, platform: topPost.platform, topPost, posts: list.length };
    })
    .sort((a, b) => (b.topPost.views ?? -1) - (a.topPost.views ?? -1));
}
