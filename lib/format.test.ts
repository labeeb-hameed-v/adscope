import { describe, expect, it } from 'vitest';
import { compactCount, relativeTime, reviewsLabel } from './format';

const NOW = new Date('2025-06-30T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const H = 3_600_000;
const D = 24 * H;

describe('relativeTime', () => {
  it('handles minutes, hours and days', () => {
    expect(relativeTime(ago(10_000), NOW)).toBe('just now');
    expect(relativeTime(ago(5 * 60_000), NOW)).toBe('5m ago');
    expect(relativeTime(ago(3 * H), NOW)).toBe('3h ago');
    expect(relativeTime(ago(3 * D), NOW)).toBe('3d ago');
  });
  it('handles weeks, months and years', () => {
    expect(relativeTime(ago(14 * D), NOW)).toBe('2w ago');
    expect(relativeTime(ago(150 * D), NOW)).toBe('5mo ago');
    expect(relativeTime(ago(800 * D), NOW)).toBe('2y ago');
  });
  it('treats future dates as just now', () => {
    expect(relativeTime(new Date(NOW.getTime() + D), NOW)).toBe('just now');
  });
});

describe('compactCount', () => {
  it('abbreviates thousands and millions', () => {
    expect(compactCount(950)).toBe('950');
    expect(compactCount(1_200)).toBe('1.2k');
    expect(compactCount(652_431)).toBe('652k');
    expect(compactCount(1_234_567)).toBe('1.2M');
    expect(compactCount(25_000_000)).toBe('25M');
  });
  it('labels reviews', () => {
    expect(reviewsLabel(652_431)).toBe('652k reviews');
    expect(reviewsLabel(1)).toBe('1 review');
  });
});
