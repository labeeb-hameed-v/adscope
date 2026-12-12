import { describe, expect, it } from 'vitest';
import { parseStoreId, toAppInfo } from './appstore';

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
    });
    expect(toAppInfo({})).toBeNull();
  });
});
