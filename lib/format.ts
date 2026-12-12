// Small pure formatters for the app header. All take explicit inputs so they are testable.

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** "just now", "5m ago", "3h ago", "3d ago", "2w ago", "5mo ago", "2y ago". Future dates read "just now". */
export function relativeTime(date: Date, now: Date): string {
  const ms = now.getTime() - date.getTime();
  if (ms < MIN) return 'just now';
  if (ms < HOUR) return `${Math.floor(ms / MIN)}m ago`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h ago`;
  const days = Math.floor(ms / DAY);
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

/** 652_431 -> "652k", 1_234_567 -> "1.2M", 950 -> "950". */
export function compactCount(n: number): string {
  const trim = (v: number) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
  if (n >= 1_000_000) return `${trim(n / 1_000_000)}M`;
  if (n >= 1_000) return `${trim(n / 1_000)}k`;
  return String(n);
}

/** "652k reviews"; singular for exactly one. */
export function reviewsLabel(count: number): string {
  return `${compactCount(count)} ${count === 1 ? 'review' : 'reviews'}`;
}
