import type { Platform, Post, Profile } from './types';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Counts arrive as numbers; anything else (missing, null, NaN) is unknown, never 0. */
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

/** /free/{tiktok,instagram}/profile output -> Profile. Tolerates missing fields. */
export function normalizeProfile(raw: unknown): Profile | null {
  if (!isRec(raw)) return null;
  const handle = str(raw.handle);
  if (!handle) return null;
  return {
    handle: handle.replace(/^@/, ''),
    displayName: str(raw.displayName),
    bio: str(raw.bio),
    followers: num(raw.followers),
    postsCount: num(raw.posts),
    avatarUrl: str(raw.avatarUrl),
    externalUrl: str(raw.externalUrl),
  };
}

/** /free/tiktok/{videos,search} (`videos`) and /free/instagram/posts (`posts`) output -> Post[]. */
export function normalizePosts(platform: Platform, raw: unknown): Post[] {
  if (!isRec(raw)) return [];
  const list = Array.isArray(raw.videos) ? raw.videos : Array.isArray(raw.posts) ? raw.posts : [];
  const out: Post[] = [];
  for (const item of list) {
    if (!isRec(item)) continue;
    const id = str(item.id);
    const url = str(item.url);
    const author = isRec(item.author) ? str(item.author.handle) : null;
    const handle = author ?? str(raw.handle);
    if (!id || !url || !handle) continue;
    const at = str(item.postedAt);
    const date = at ? new Date(at) : null;
    out.push({
      platform,
      postId: id,
      handle: handle.replace(/^@/, ''),
      url,
      thumbnailUrl: str(item.thumbnailUrl),
      caption: str(item.text),
      views: num(item.views),
      likes: num(item.likes),
      comments: num(item.comments),
      shares: num(item.shares),
      postedAt: date && !Number.isNaN(date.getTime()) ? date : null,
      raw: item,
    });
  }
  return out;
}
