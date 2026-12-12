import { describe, expect, it } from 'vitest';
import { parseStoreId, priceLabelOf, toAppInfo } from './appstore';

describe('parseStoreId', () => {
  it('parses a bare numeric id', () => {
    expect(parseStoreId('6480417616')).toBe('6480417616');
    expect(parseStoreId('  6480417616 ')).toBe('6480417616');
  });
  it('parses id-prefixed ids', () => {
    expect(parseStoreId('id6480417616')).toBe('6480417616');
  });
  it('parses apps.apple.com URLs', () => {
    expect(parseStoreId('https://apps.apple.com/us/app/cal-ai-calorie-tracker/id6480417616')).toBe('6480417616');
    expect(parseStoreId('https://apps.apple.com/us/app/cal-ai/id6480417616?uo=2')).toBe('6480417616');
    expect(parseStoreId('apps.apple.com/gb/app/duolingo/id570060128')).toBe('570060128');
  });
  it('parses itunes.apple.com URLs', () => {
    expect(parseStoreId('https://itunes.apple.com/app/id570060128')).toBe('570060128');
    expect(parseStoreId('https://itunes.apple.com/us/app/duolingo/id570060128?mt=8')).toBe('570060128');
    expect(parseStoreId('https://itunes.apple.com/lookup?id=570060128')).toBe('570060128');
  });
  it('rejects names and foreign URLs', () => {
    expect(parseStoreId('Cal AI')).toBeNull();
    expect(parseStoreId('')).toBeNull();
    expect(parseStoreId('123')).toBeNull();
    expect(parseStoreId('https://example.com/app/id6480417616')).toBeNull();
  });
});

describe('toAppInfo', () => {
  it('maps iTunes fields', () => {
    expect(toAppInfo({ trackId: 1, trackName: 'A', artistName: 'Dev', artworkUrl100: 'u' })).toEqual({
      storeId: '1', name: 'A', developer: 'Dev', iconUrl: 'u', storeUrl: null, website: null,
      rating: null, ratingCount: null, priceLabel: null, category: null, releasedAt: null, updatedAtStore: null,
    });
    expect(toAppInfo({})).toBeNull();
  });
  it('maps store facts', () => {
    const info = toAppInfo({
      trackId: 1, trackName: 'A', averageUserRating: 4.76543, userRatingCount: 652431, formattedPrice: 'Free',
      primaryGenreName: 'Health & Fitness', releaseDate: '2024-05-01T07:00:00Z', currentVersionReleaseDate: '2025-06-27T10:00:00Z',
    });
    expect(info).toMatchObject({ rating: 4.77, ratingCount: 652431, priceLabel: 'Free', category: 'Health & Fitness' });
    expect(info?.updatedAtStore?.toISOString()).toBe('2025-06-27T10:00:00.000Z');
  });
  it('formats a price when only the number is given', () => {
    expect(priceLabelOf({ price: 0 })).toBe('Free');
    expect(priceLabelOf({ price: 4.99, currency: 'USD' })).toBe('$4.99');
    expect(priceLabelOf({})).toBeNull();
  });
});
