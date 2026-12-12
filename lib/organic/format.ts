/** 1234567 -> "1.2M", 4400 -> "4.4K", null -> "—". Never invents numbers. */
export function formatCount(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const trim = (v: number) => v.toFixed(1).replace(/\.0$/, '');
  if (abs >= 999_950_000) return `${trim(n / 1e9)}B`;
  if (abs >= 999_950) return `${trim(n / 1e6)}M`;
  if (abs >= 1000) return `${trim(n / 1e3)}K`;
  return String(Math.round(n));
}

export function formatPercent(ratio: number | null | undefined): string {
  if (ratio == null || !Number.isFinite(ratio)) return '—';
  return `${(ratio * 100).toFixed(ratio < 0.1 ? 1 : 0).replace(/\.0$/, '')}%`;
}

export function formatPerWeek(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return n >= 10 ? String(Math.round(n)) : n.toFixed(1).replace(/\.0$/, '');
}
