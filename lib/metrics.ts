// Pure dashboard metrics. All functions take an explicit `now` so they are testable.

export interface Ad {
  adArchiveId: string;
  pageId: string;
  isActive: boolean | null;
  startDate: Date | null;
  endDate: Date | null;
  collationCount: number | null;
  platforms: string[] | null;
  displayFormat: string | null;
  body: string | null;
  title: string | null;
  ctaText: string | null;
  thumbnailUrl: string | null;
  videoUrl: string | null;
}

const DAY = 86_400_000;
const WEEK = 7 * DAY;

export const WINNER_MIN_DAYS = 30;
export const WINNER_MIN_COPIES = 3;

/** Whole days an ad has run: active ads run until now, stopped ads until end date. Null if unknown. */
export function daysRunning(ad: Pick<Ad, 'startDate' | 'endDate' | 'isActive'>, now: Date): number | null {
  if (!ad.startDate) return null;
  const end = ad.isActive ? now : (ad.endDate ?? ad.startDate);
  return Math.max(0, Math.floor((end.getTime() - ad.startDate.getTime()) / DAY));
}

export function isWinner(ad: Ad, now: Date): boolean {
  const d = daysRunning(ad, now);
  return d !== null && d >= WINNER_MIN_DAYS && (ad.collationCount ?? 0) >= WINNER_MIN_COPIES;
}

export type PlatformGroup = 'meta' | 'instagram';

export function platformGroup(platforms: string[] | null): PlatformGroup {
  return platforms?.some((p) => p.toUpperCase() === 'INSTAGRAM') ? 'instagram' : 'meta';
}

export interface WeekBucket {
  weekStart: Date;
  weekEnd: Date;
  meta: number;
  instagram: number;
}

/** 12 trailing 7-day windows ending at `now`, oldest first. An ad counts if it ran at any time in the window. */
export function weeklyBuckets(ads: Ad[], now: Date, weeks = 12): WeekBucket[] {
  const buckets: WeekBucket[] = [];
  for (let i = 0; i < weeks; i++) {
    const weekEnd = new Date(now.getTime() - (weeks - 1 - i) * WEEK);
    buckets.push({ weekStart: new Date(weekEnd.getTime() - WEEK), weekEnd, meta: 0, instagram: 0 });
  }
  for (const ad of ads) {
    if (!ad.startDate) continue;
    const start = ad.startDate.getTime();
    // Active ads with no end date are still running; stopped ads with no end date count only at their start.
    const end = ad.endDate ? ad.endDate.getTime() : ad.isActive ? Infinity : start;
    const group = platformGroup(ad.platforms);
    for (const b of buckets) {
      if (start <= b.weekEnd.getTime() && end >= b.weekStart.getTime()) b[group]++;
    }
  }
  return buckets;
}

export const PLACEMENTS = [
  { key: 'INSTAGRAM', label: 'Instagram', color: 'instagram' },
  { key: 'FACEBOOK', label: 'Facebook', color: 'meta' },
  { key: 'MESSENGER', label: 'Messenger', color: 'meta' },
  { key: 'THREADS', label: 'Threads', color: 'meta' },
  { key: 'WHATSAPP', label: 'WhatsApp', color: 'meta' },
] as const;

export interface PlacementShare {
  key: string;
  label: string;
  color: PlatformGroup;
  /** Whole percent of the app's ads that include this platform; null when there are no ads. */
  pct: number | null;
}

export function placementShares(ads: Ad[]): PlacementShare[] {
  return PLACEMENTS.map((p) => {
    const n = ads.filter((a) => a.platforms?.some((x) => x.toUpperCase() === p.key)).length;
    return { key: p.key, label: p.label, color: p.color, pct: ads.length ? Math.round((n / ads.length) * 100) : null };
  });
}

export interface Kpis {
  activeNow: number;
  seenAllTime: number;
  newThisWeek: number;
  longestRunningDays: number | null;
  mostScaled: number | null;
}

export function computeKpis(ads: Ad[], now: Date, totalReported: number | null): Kpis {
  let longest: number | null = null;
  let mostScaled: number | null = null;
  let activeNow = 0;
  let newThisWeek = 0;
  for (const ad of ads) {
    if (ad.isActive) activeNow++;
    if (ad.startDate && now.getTime() - ad.startDate.getTime() <= WEEK && ad.startDate <= now) newThisWeek++;
    const d = daysRunning(ad, now);
    if (d !== null && (longest === null || d > longest)) longest = d;
    if (ad.collationCount != null && (mostScaled === null || ad.collationCount > mostScaled)) mostScaled = ad.collationCount;
  }
  return {
    activeNow,
    seenAllTime: Math.max(ads.length, totalReported ?? 0),
    newThisWeek,
    longestRunningDays: longest,
    mostScaled,
  };
}

export interface AdFilters {
  activeOnly?: boolean;
  videoOnly?: boolean;
  winnersOnly?: boolean;
}

/** Filters, then sorts by days running (longest first). */
export function filterAndSortAds(ads: Ad[], filters: AdFilters, now: Date): Ad[] {
  return ads
    .filter((a) => (!filters.activeOnly || a.isActive) && (!filters.videoOnly || !!a.videoUrl) && (!filters.winnersOnly || isWinner(a, now)))
    .map((a) => ({ a, d: daysRunning(a, now) ?? -1 }))
    .sort((x, y) => y.d - x.d)
    .map((x) => x.a);
}
