import { describe, expect, it } from 'vitest';
import { isAllowedImageUrl, proxiedImage } from './img';

describe('image proxy allowlist', () => {
  it('allows TikTok and Instagram CDNs', () => {
    expect(isAllowedImageUrl('https://p16-sign-va.tiktokcdn.com/a.jpg')).toBe(true);
    expect(isAllowedImageUrl('https://p19.tiktokcdn-us.com/a.jpg')).toBe(true);
    expect(isAllowedImageUrl('https://scontent-lhr8-1.cdninstagram.com/a.jpg')).toBe(true);
    expect(isAllowedImageUrl('https://scontent.fbcdn.net/a.jpg')).toBe(true);
  });
  it('rejects other hosts and schemes', () => {
    expect(isAllowedImageUrl('https://evil.com/a.jpg')).toBe(false);
    expect(isAllowedImageUrl('https://cdninstagram.com.evil.com/a.jpg')).toBe(false);
    expect(isAllowedImageUrl('http://scontent.cdninstagram.com/a.jpg')).toBe(false);
    expect(isAllowedImageUrl('http://localhost:5432')).toBe(false);
  });
  it('builds proxy urls', () => {
    expect(proxiedImage(null)).toBeNull();
    expect(proxiedImage('https://x.fbcdn.net/a?b=1')).toBe('/api/img?u=https%3A%2F%2Fx.fbcdn.net%2Fa%3Fb%3D1');
  });
});
