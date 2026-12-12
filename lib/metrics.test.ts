import { describe, expect, it } from 'vitest';
import {
  computeKpis, daysRunning, filterAndSortAds, isWinner, placementShares, platformGroup, weeklyBuckets, type Ad,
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

describe('platformGroup', () => {
  it('prefers instagram when present', () => {
    expect(platformGroup(['FACEBOOK', 'INSTAGRAM'])).toBe('instagram');
    expect(platformGroup(['FACEBOOK', 'MESSENGER'])).toBe('meta');
    expect(platformGroup(null)).toBe('meta');
  });
});

describe('weeklyBuckets', () => {
  it('returns 12 buckets ending at now', () => {
    const b = weeklyBuckets([], NOW);
    expect(b).toHaveLength(12);
    expect(b[11].weekEnd.getTime()).toBe(NOW.getTime());
    expect(b[0].weekStart.getTime()).toBe(NOW.getTime() - 12 * 7 * 86_400_000);
  });
  it('counts running ads per week and groups by platform', () => {
    const ads = [
      ad({ startDate: d('2025-06-25T00:00:00Z') }), // active, only last week
      ad({ startDate: d('2025-01-01T00:00:00Z'), platforms: ['INSTAGRAM', 'FACEBOOK'] }), // active all along
      ad({ isActive: false, startDate: d('2025-04-01T00:00:00Z'), endDate: d('2025-04-20T00:00:00Z') }), // stopped
      ad({ startDate: null }),
    ];
    const b = weeklyBuckets(ads, NOW);
    expect(b[11]).toMatchObject({ meta: 1, instagram: 1 });
    expect(b[10]).toMatchObject({ meta: 0, instagram: 1 });
    // week 0 spans 2025-04-07..04-14: stopped ad running, plus the long-running instagram ad
    expect(b[0]).toMatchObject({ meta: 1, instagram: 1 });
    expect(b[5].meta).toBe(0); // 2025-05-19..05-26: stopped ad is over
  });
  it('treats stopped ads without end date as a single point', () => {
    const b = weeklyBuckets([ad({ isActive: false, startDate: d('2025-06-25T00:00:00Z'), endDate: null })], NOW);
    expect(b.map((x) => x.meta)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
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

describe('computeKpis', () => {
  const ads = [
    ad({ startDate: d('2025-06-28T00:00:00Z'), collationCount: 14 }),
    ad({ startDate: d('2025-01-01T00:00:00Z'), collationCount: 3 }),
    ad({ isActive: false, startDate: d('2025-02-01T00:00:00Z'), endDate: d('2025-03-01T00:00:00Z'), collationCount: 1 }),
  ];
  it('computes the tiles', () => {
    expect(computeKpis(ads, NOW, null)).toEqual({
      activeNow: 2, seenAllTime: 3, newThisWeek: 1, longestRunningDays: 180, mostScaled: 14,
    });
  });
  it('uses the larger of stored vs reported total', () => {
    expect(computeKpis(ads, NOW, 1447).seenAllTime).toBe(1447);
    expect(computeKpis(ads, NOW, 2).seenAllTime).toBe(3);
  });
  it('handles no ads', () => {
    expect(computeKpis([], NOW, null)).toEqual({
      activeNow: 0, seenAllTime: 0, newThisWeek: 0, longestRunningDays: null, mostScaled: null,
    });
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
