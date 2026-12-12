import type { Confidence, MatchKind, Platform, Profile } from './types';

const IG_RESERVED = new Set([
  'p', 'reel', 'reels', 'explore', 'accounts', 'stories', 'tv', 'share', 'about', 'developer', 'direct', 'web',
  'legal', 'privacy', 'static', 'directory', 'sharer', 'sharer.php', 'tr', 'login', 'popular', 'oauth',
]);

export interface SocialHandles {
  tiktok: string[];
  instagram: string[];
}

const cleanHandle = (h: string) => h.replace(/\.+$/, '').toLowerCase();

/** Pulls tiktok.com/@handle and instagram.com/handle links out of HTML, in order of first appearance. */
export function extractSocialHandles(html: string): SocialHandles {
  const tiktok: string[] = [];
  const instagram: string[] = [];
  for (const m of html.matchAll(/tiktok\.com\/@([A-Za-z0-9._]{2,32})/gi)) {
    const h = cleanHandle(m[1]);
    if (h && !tiktok.includes(h)) tiktok.push(h);
  }
  for (const m of html.matchAll(/instagram\.com\/([A-Za-z0-9._]{2,30})(?=[/?"'\s<>)\\#]|$)/gi)) {
    const h = cleanHandle(m[1]);
    if (h && !IG_RESERVED.has(h) && !instagram.includes(h)) instagram.push(h);
  }
  return { tiktok, instagram };
}

export const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** "Cal AI - Calorie Tracker" -> "Cal AI". */
export function shortName(appName: string): string {
  return appName.split(/\s[-–—|:]\s|:\s|\s\|\s/)[0].trim() || appName.trim();
}

export function websiteDomain(website: string | null | undefined): string | null {
  if (!website) return null;
  try {
    return new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

/** Guessed handles from the app name, most likely first. */
export function nameCandidates(appName: string): string[] {
  const slug = compact(shortName(appName));
  if (slug.length < 3) return [];
  return [slug, `${slug}app`, `get${slug}`, `use${slug}`];
}

export interface ScoreContext {
  storeId: string;
  appName: string;
  website: string | null;
  /** handle was found as a link on the developer website */
  fromWebsite: boolean;
}

export interface Match {
  match: MatchKind;
  confidence: Confidence;
}

/** Decides whether a fetched profile really is the app's account. Returns null to reject it. */
export function scoreProfile(profile: Profile, ctx: ScoreContext): Match | null {
  if (ctx.fromWebsite) return { match: 'website', confidence: 'high' };

  const haystack = `${profile.bio ?? ''} ${profile.externalUrl ?? ''}`.toLowerCase();
  const domain = websiteDomain(ctx.website);
  if (haystack.includes(`id${ctx.storeId}`) || (domain && haystack.includes(domain))) {
    return { match: 'bio_link', confidence: 'high' };
  }

  const name = compact(shortName(ctx.appName));
  if (name.length < 3) return null;
  // The handle alone proves nothing (a stranger can own @calai); the display name has to carry the app name.
  const display = profile.displayName ? compact(profile.displayName) : '';
  if (display === name) return { match: 'name', confidence: 'medium' };
  if (display.includes(name)) return { match: 'name', confidence: 'low' };
  return null;
}

export interface Resolved extends Match {
  profile: Profile;
}

/**
 * Tries candidates in order (website links first, then handles known from the other platform, then name guesses),
 * spending at most `maxProbes` profile lookups. `fetchProfile` returns null when the account does not exist.
 */
export async function resolveAccount(opts: {
  platform: Platform;
  websiteHandles: string[];
  extraHandles: string[];
  ctx: Omit<ScoreContext, 'fromWebsite'>;
  fetchProfile: (handle: string) => Promise<Profile | null>;
  maxProbes?: number;
}): Promise<Resolved | null> {
  const max = opts.maxProbes ?? 2;
  const queue: { handle: string; fromWebsite: boolean }[] = [];
  const seen = new Set<string>();
  const add = (handle: string, fromWebsite: boolean) => {
    const h = handle.toLowerCase();
    if (!seen.has(h)) {
      seen.add(h);
      queue.push({ handle: h, fromWebsite });
    }
  };
  opts.websiteHandles.forEach((h) => add(h, true));
  opts.extraHandles.forEach((h) => add(h, false));
  nameCandidates(opts.ctx.appName).forEach((h) => add(h, false));

  for (const cand of queue.slice(0, max)) {
    const profile = await opts.fetchProfile(cand.handle);
    if (!profile || profile.postsCount === 0) continue;
    const m = scoreProfile(profile, { ...opts.ctx, fromWebsite: cand.fromWebsite });
    if (m) return { profile, ...m };
  }
  return null;
}

/** Does a post caption talk about the app? Whole-word name match, @brandhandle or #slug. */
export function mentionsApp(caption: string | null, appName: string, brandHandles: string[]): boolean {
  if (!caption) return false;
  const lower = caption.toLowerCase();
  const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
  const name = shortName(appName);
  if (compact(name).length >= 3 && words(caption).includes(words(name))) return true;
  const slug = compact(name);
  if (slug.length >= 3 && new RegExp(`#${slug}(?![a-z0-9])`).test(lower)) return true;
  return brandHandles.some((h) => h && lower.includes(`@${h.toLowerCase()}`));
}

/** Fetches the developer website and pulls its social handles. Never throws. */
export async function fetchWebsiteHandles(website: string | null | undefined): Promise<SocialHandles> {
  const empty = { tiktok: [], instagram: [] };
  if (!website) return empty;
  try {
    const res = await fetch(/^https?:\/\//i.test(website) ? website : `https://${website}`, {
      signal: AbortSignal.timeout(5000),
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; adscope/1.0)', Accept: 'text/html' },
    });
    if (!res.ok) return empty;
    return extractSocialHandles((await res.text()).slice(0, 2_000_000));
  } catch {
    return empty;
  }
}
