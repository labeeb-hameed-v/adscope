// TikTok/Instagram CDNs refuse hotlinking, so images go through /api/img.
// Only these CDN hosts are proxied, so the route is not an open proxy.
const ALLOWED = [/(^|\.)tiktokcdn(-[a-z]+)?\.com$/, /(^|\.)cdninstagram\.com$/, /(^|\.)fbcdn\.net$/];

export function isAllowedImageUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && ALLOWED.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

export function proxiedImage(url: string | null | undefined): string | null {
  return url ? `/api/img?u=${encodeURIComponent(url)}` : null;
}
