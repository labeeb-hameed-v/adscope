import { describe, expect, it } from 'vitest';
import { appRowFromItunes, isFresh, priceLabel } from './appinfo.mjs';

describe('priceLabel', () => {
  it('uses Apple\'s formatted price', () => {
    expect(priceLabel({ formattedPrice: 'Free', price: 0 })).toBe('Free');
    expect(priceLabel({ formattedPrice: '$4.99', price: 4.99 })).toBe('$4.99');
  });
  it('formats the number when there is no formatted price', () => {
    expect(priceLabel({ price: 0 })).toBe('Free');
    expect(priceLabel({ price: 2.5, currency: 'USD' })).toBe('$2.50');
  });
  it('is null when unknown', () => {
    expect(priceLabel({})).toBeNull();
  });
});

describe('appRowFromItunes', () => {
  const r = {
    trackId: 6480417616, trackName: 'Cal AI', sellerName: 'Viral Development', artworkUrl512: 'big', artworkUrl100: 'small',
    trackViewUrl: 'https://apps.apple.com/app/id6480417616', averageUserRating: 4.76543, userRatingCount: 652431,
    formattedPrice: 'Free', primaryGenreName: 'Health & Fitness', releaseDate: '2024-05-01T07:00:00Z',
    currentVersionReleaseDate: '2025-06-27T10:00:00Z',
  };
  it('maps the store fields', () => {
    expect(appRowFromItunes(r)).toMatchObject({
      store_id: '6480417616', name: 'Cal AI', developer: 'Viral Development', icon_url: 'big',
      rating: 4.77, rating_count: 652431, price_label: 'Free', category: 'Health & Fitness',
    });
    expect(appRowFromItunes(r).updated_at_store.toISOString()).toBe('2025-06-27T10:00:00.000Z');
    expect(appRowFromItunes(r).released_at.toISOString()).toBe('2024-05-01T07:00:00.000Z');
  });
  it('uses null for missing fields and rejects unusable results', () => {
    const row = appRowFromItunes({ trackId: 1, trackName: 'X' });
    expect(row).toMatchObject({ rating: null, rating_count: null, price_label: null, category: null, released_at: null, updated_at_store: null });
    expect(appRowFromItunes(undefined)).toBeNull();
    expect(appRowFromItunes({ trackId: 1 })).toBeNull();
  });
});

describe('isFresh', () => {
  const now = new Date('2025-06-30T12:00:00Z');
  it('is fresh within 24h', () => {
    expect(isFresh(new Date('2025-06-30T00:00:00Z'), now)).toBe(true);
  });
  it('is stale after 24h or when never collected', () => {
    expect(isFresh(new Date('2025-06-29T11:00:00Z'), now)).toBe(false);
    expect(isFresh(null, now)).toBe(false);
  });
  it('force always collects', () => {
    expect(isFresh(new Date('2025-06-30T11:00:00Z'), now, true)).toBe(false);
  });
});
