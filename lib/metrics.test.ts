import { describe, expect, it } from 'vitest';
import {
  activeCreativesSub, computeKpis, daysRunning, filterAndSortAds, isWinner, placementShares, adPlatforms, sumPageCounts, weeklyActiveByPlatform, type Ad,
} from './metrics';

const NOW = new Date('2025-06-30T12:00:00Z');
const d = (s: string) => new Date(s);

function ad(over: Partial<Ad> = {}): Ad {
  return {
    adArchiveId: Math.random().toString(36), pageId: 'p', isActive: true, startDate: d('2025-06-20T00:00:00Z'),
    endDate: null, collationCount: 1, platforms: ['FACEBOOK'], displayFormat: 'IMAGE', body: null, title: null,
    ctaText: null, thumbnailUrl: null, videoUrl: null, ...over,
  };
}

describe('daysRunning', () => {
  it('counts to now for active ads', () => {
    expect(daysRunning(ad({ startDate: d('2025-05-31T12:00:00Z') }), NOW)).toBe(30);
  });
  it('counts to end date for stopped ads', () => {
    expect(daysRunning(ad({ isActive: false, startDate: d('2025-01-01T00:00:00Z'), endDate: d('2025-01-11T00:00:00Z') }), NOW)).toBe(10);
  });
  it('is null without start and 0 for stopped ads without end', () => {
    expect(daysRunning(ad({ startDate: null }), NOW)).toBeNull();
    expect(daysRunning(ad({ isActive: false, endDate: null }), NOW)).toBe(0);
  });
});

describe('isWinner', () => {
  it('needs 30+ days and 3+ copies', () => {
    const old = d('2025-05-01T00:00:00Z');
    expect(isWinner(ad({ startDate: old, collationCount: 3 }), NOW)).toBe(true);
    expect(isWinner(ad({ startDate: old, collationCount: 2 }), NOW)).toBe(false);
    expect(isWinner(ad({ collationCount: 9 }), NOW)).toBe(false);
    expect(isWinner(ad({ startDate: old, collationCount: null }), NOW)).toBe(false);
  });
});

describe('adPlatforms', () => {
  it('returns known platforms in display order and ignores others', () => {
    expect(adPlatforms(['threads', 'AUDIENCE_NETWORK', 'INSTAGRAM', 'FACEBOOK']).map((p) => p.label)).toEqual(['Facebook', 'Instagram', 'Threads']);
    expect(adPlatforms(null)).toEqual([]);
  });
});

describe('weeklyActiveByPlatform', () => {
  it('returns 12 weeks ending at now with zeroed series', () => {
    const r = weeklyActiveByPlatform([], NOW);
    expect(r.weeks).toHaveLength(12);
    expect(r.weeks[11].end.getTime()).toBe(NOW.getTime());
    expect(r.series.FACEBOOK).toEqual(new Array(12).fill(0));
    expect(Object.keys(r.series)).toEqual(['FACEBOOK', 'INSTAGRAM', 'MESSENGER', 'THREADS', 'WHATSAPP']);
  });
  it('counts a multi-platform ad once in each platform and stopped ads only while running', () => {
    const ads = [
      ad({ startDate: d('2025-06-25T00:00:00Z'), platforms: ['FACEBOOK'] }), // last week only
      ad({ startDate: d('2025-01-01T00:00:00Z'), platforms: ['FACEBOOK', 'INSTAGRAM', 'AUDIENCE_NETWORK'] }), // all along
      ad({ isActive: false, startDate: d('2025-04-01T00:00:00Z'), endDate: d('2025-04-20T00:00:00Z'), platforms: ['MESSENGER'] }),
      ad({ startDate: null }),
    ];
    const { series } = weeklyActiveByPlatform(ads, NOW);
    expect(series.FACEBOOK[11]).toBe(2);
    expect(series.FACEBOOK[10]).toBe(1);
    expect(series.INSTAGRAM[11]).toBe(1);
    expect(series.INSTAGRAM[0]).toBe(1);
    // week 0 spans 2025-04-07..04-14: stopped messenger ad running; by week 5 (05-19..05-26) it is over
    expect(series.MESSENGER[0]).toBe(1);
    expect(series.MESSENGER[5]).toBe(0);
    expect(series.THREADS.every((n) => n === 0)).toBe(true);
  });
  it('treats stopped ads without end date as a single point', () => {
    const { series } = weeklyActiveByPlatform([ad({ isActive: false, startDate: d('2025-06-25T00:00:00Z'), endDate: null })], NOW);
    expect(series.FACEBOOK).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  });
});

describe('placementShares', () => {
  it('computes percent per platform and none for empty', () => {
    const ads = [
      ad({ platforms: ['FACEBOOK', 'INSTAGRAM'] }),
      ad({ platforms: ['FACEBOOK', 'AUDIENCE_NETWORK'] }),
      ad({ platforms: ['INSTAGRAM', 'MESSENGER'] }),
      ad({ platforms: null }),
    ];
    const s = Object.fromEntries(placementShares(ads).map((p) => [p.key, p.pct]));
    expect(s).toEqual({ INSTAGRAM: 50, FACEBOOK: 50, MESSENGER: 25, THREADS: 0, WHATSAPP: 0 });
    expect(placementShares([]).every((p) => p.pct === null)).toBe(true);
    expect(placementShares(ads).some((p) => p.key === 'AUDIENCE_NETWORK')).toBe(false);
  });
});

describe('sumPageCounts', () => {
  it('sums Meta totals across pages', () => {
    expect(sumPageCounts([
      { metaActiveTotal: 10, metaAllTotal: 100, reportedTotal: 90 },
      { metaActiveTotal: 5, metaAllTotal: 20, reportedTotal: null },
    ])).toEqual({ activeTotal: 15, allTotal: 120 });
  });
  it('falls back to the last reported total for all-time, never for active', () => {
    expect(sumPageCounts([{ metaActiveTotal: null, metaAllTotal: null, reportedTotal: 42 }]))
      .toEqual({ activeTotal: null, allTotal: 42 });
  });
  it('ignores unknown pages when others are known, and is null when none are', () => {
    expect(sumPageCounts([
      { metaActiveTotal: 7, metaAllTotal: 7, reportedTotal: null },
      { metaActiveTotal: null, metaAllTotal: null, reportedTotal: null },
    ])).toEqual({ activeTotal: 7, allTotal: 7 });
    expect(sumPageCounts([])).toEqual({ activeTotal: null, allTotal: null });
  });
  it('keeps a real zero', () => {
    expect(sumPageCounts([{ metaActiveTotal: 0, metaAllTotal: 0, reportedTotal: 5 }])).toEqual({ activeTotal: 0, allTotal: 0 });
  });
});

describe('computeKpis', () => {
  const ads = [
    ad({ startDate: d('2025-06-28T00:00:00Z'), collationCount: 14, collationId: 'c1' }),
    ad({ startDate: d('2025-01-01T00:00:00Z'), collationCount: 3, collationId: 'c1' }),
    ad({ startDate: d('2025-01-02T00:00:00Z'), collationCount: 2 }),
    ad({ isActive: false, startDate: d('2025-02-01T00:00:00Z'), endDate: d('2025-03-01T00:00:00Z'), collationCount: 1, collationId: 'c9' }),
  ];
  const counts = { activeTotal: 120, allTotal: 1447 };
  it('takes Meta counts for the count tiles and stored ads for the rest', () => {
    expect(computeKpis(ads, NOW, counts)).toEqual({
      activeNow: 120, seenAllTime: 1447, activeCreatives: 2, activeStored: 3,
      newThisWeek: 1, longestRunningDays: 180, mostScaled: 14,
    });
  });
  it('counts creatives by collation id, falling back to the ad id; ignores stopped ads', () => {
    expect(computeKpis(ads, NOW, counts).activeCreatives).toBe(2);
  });
  it('keeps unknown Meta counts as null', () => {
    const k = computeKpis(ads, NOW, { activeTotal: null, allTotal: null });
    expect(k.activeNow).toBeNull();
    expect(k.seenAllTime).toBeNull();
  });
  it('handles no ads', () => {
    expect(computeKpis([], NOW, { activeTotal: null, allTotal: null })).toEqual({
      activeNow: null, seenAllTime: null, activeCreatives: 0, activeStored: 0,
      newThisWeek: 0, longestRunningDays: null, mostScaled: null,
    });
  });
});

describe('activeCreativesSub', () => {
  it('says how many ads were collected when we hold fewer than Meta reports', () => {
    expect(activeCreativesSub(10, 120)).toBe('from 10 ads collected');
  });
  it('says unique creatives when we have them all or Meta count is unknown', () => {
    expect(activeCreativesSub(120, 120)).toBe('unique creatives');
    expect(activeCreativesSub(130, 120)).toBe('unique creatives');
    expect(activeCreativesSub(10, null)).toBe('unique creatives');
  });
});

describe('filterAndSortAds', () => {
  const a1 = ad({ adArchiveId: 'a1', startDate: d('2025-06-01T00:00:00Z'), videoUrl: 'v', collationCount: 5 });
  const a2 = ad({ adArchiveId: 'a2', startDate: d('2025-04-01T00:00:00Z'), collationCount: 5 });
  const a3 = ad({ adArchiveId: 'a3', isActive: false, startDate: d('2025-05-01T00:00:00Z'), endDate: d('2025-05-05T00:00:00Z') });
  it('sorts by days running desc', () => {
    expect(filterAndSortAds([a1, a2, a3], {}, NOW).map((a) => a.adArchiveId)).toEqual(['a2', 'a1', 'a3']);
  });
  it('applies filters', () => {
    expect(filterAndSortAds([a1, a2, a3], { activeOnly: true }, NOW)).toHaveLength(2);
    expect(filterAndSortAds([a1, a2, a3], { videoOnly: true }, NOW).map((a) => a.adArchiveId)).toEqual(['a1']);
    expect(filterAndSortAds([a1, a2, a3], { winnersOnly: true }, NOW).map((a) => a.adArchiveId)).toEqual(['a2']);
  });
});
