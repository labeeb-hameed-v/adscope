// Pure dashboard metrics. All functions take an explicit `now` so they are testable.

export interface Ad {
  adArchiveId: string;
  pageId: string;
  isActive: boolean | null;
  startDate: Date | null;
  endDate: Date | null;
  collationCount: number | null;
  /** Meta's id shared by copies of the same creative; null when the ad has none. */
  collationId?: string | null;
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

export const PLATFORMS = [
  { key: 'FACEBOOK', label: 'Facebook', color: '#1F3FD1' },
  { key: 'INSTAGRAM', label: 'Instagram', color: '#EC4899' },
  { key: 'MESSENGER', label: 'Messenger', color: '#0EA5E9' },
  { key: 'THREADS', label: 'Threads', color: '#18181B' },
  { key: 'WHATSAPP', label: 'WhatsApp', color: '#15803D' },
] as const;

export type PlatformKey = (typeof PLATFORMS)[number]['key'];

/** Known platforms an ad runs on, in display order. Unknown ones (e.g. AUDIENCE_NETWORK) are ignored. */
export function adPlatforms(platforms: string[] | null): (typeof PLATFORMS)[number][] {
  const set = new Set((platforms ?? []).map((p) => p.toUpperCase()));
  return PLATFORMS.filter((p) => set.has(p.key));
}

export interface WeeklyPlatformSeries {
  weeks: { label: string; end: Date }[];
  series: Record<PlatformKey, number[]>;
}

const weekLabel = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/**
 * Per-platform count of ads running in each of `weeks` trailing 7-day windows ending at `now`, oldest first.
 * An ad counts if it ran at any time in the window; an ad on several platforms counts once in each series.
 */
export function weeklyActiveByPlatform(ads: Ad[], now: Date, weeks = 12): WeeklyPlatformSeries {
  const ends = Array.from({ length: weeks }, (_, i) => new Date(now.getTime() - (weeks - 1 - i) * WEEK));
  const series = Object.fromEntries(PLATFORMS.map((p) => [p.key, new Array<number>(weeks).fill(0)])) as Record<PlatformKey, number[]>;
  for (const ad of ads) {
    if (!ad.startDate) continue;
    const start = ad.startDate.getTime();
    // Active ads with no end date are still running; stopped ads with no end date count only at their start.
    const end = ad.endDate ? ad.endDate.getTime() : ad.isActive ? Infinity : start;
    const plats = adPlatforms(ad.platforms);
    ends.forEach((weekEnd, i) => {
      if (start <= weekEnd.getTime() && end >= weekEnd.getTime() - WEEK) for (const p of plats) series[p.key][i]++;
    });
  }
  return { weeks: ends.map((end) => ({ label: weekLabel(end), end })), series };
}

export interface PlacementShare {
  key: string;
  label: string;
  color: string;
  /** Whole percent of the app's ads that include this platform; null when there are no ads. */
  pct: number | null;
}

export function placementShares(ads: Ad[]): PlacementShare[] {
  return PLATFORMS.map((p) => {
    const n = ads.filter((a) => a.platforms?.some((x) => x.toUpperCase() === p.key)).length;
    return { key: p.key, label: p.label, color: p.color, pct: ads.length ? Math.round((n / ads.length) * 100) : null };
  });
}

/** Meta's own totals across an app's pages; null = unknown. */
export interface MetaCounts {
  activeTotal: number | null;
  allTotal: number | null;
}

export interface PageCounts {
  metaActiveTotal: number | null;
  metaAllTotal: number | null;
  /** Latest total reported by a collector run; only a fallback for metaAllTotal. */
  reportedTotal: number | null;
}

const sumKnown = (values: (number | null)[]): number | null => {
  const known = values.filter((v): v is number => v != null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};

/** One source per tile: Meta's active total, and Meta's all-time total (falling back to the last reported total). */
export function sumPageCounts(pages: PageCounts[]): MetaCounts {
  return {
    activeTotal: sumKnown(pages.map((p) => p.metaActiveTotal)),
    allTotal: sumKnown(pages.map((p) => p.metaAllTotal ?? p.reportedTotal)),
  };
}

export interface Kpis {
  /** Meta's active total for the app's pages (null = unknown). */
  activeNow: number | null;
  /** Meta's all-time total (null = unknown). */
  seenAllTime: number | null;
  /** Distinct creatives among the stored active ads. */
  activeCreatives: number;
  /** Stored ads that are active. */
  activeStored: number;
  newThisWeek: number;
  longestRunningDays: number | null;
  mostScaled: number | null;
}

export function computeKpis(ads: Ad[], now: Date, counts: MetaCounts): Kpis {
  let longest: number | null = null;
  let mostScaled: number | null = null;
  let activeStored = 0;
  let newThisWeek = 0;
  const creatives = new Set<string>();
  for (const ad of ads) {
    if (ad.isActive) {
      activeStored++;
      creatives.add(ad.collationId ?? ad.adArchiveId);
    }
    if (ad.startDate && now.getTime() - ad.startDate.getTime() <= WEEK && ad.startDate <= now) newThisWeek++;
    const d = daysRunning(ad, now);
    if (d !== null && (longest === null || d > longest)) longest = d;
    if (ad.collationCount != null && (mostScaled === null || ad.collationCount > mostScaled)) mostScaled = ad.collationCount;
  }
  return {
    activeNow: counts.activeTotal,
    seenAllTime: counts.allTotal,
    activeCreatives: creatives.size,
    activeStored,
    newThisWeek,
    longestRunningDays: longest,
    mostScaled,
  };
}

/** Sub-label for "Active creatives": says so when we only hold part of Meta's active ads. */
export function activeCreativesSub(activeStored: number, metaActive: number | null): string {
  return metaActive != null && activeStored < metaActive ? `from ${activeStored} ads collected` : 'unique creatives';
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
