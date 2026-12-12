import type { PlacementShare, WeekBucket } from '@/lib/metrics';

const label = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function WeeklyChart({ buckets }: { buckets: WeekBucket[] }) {
  const max = Math.max(1, ...buckets.map((b) => b.meta + b.instagram));
  return (
    <div className="card chart-card">
      <div className="card-head">
        <div className="card-title">Active ads, last 12 weeks</div>
        <div className="legend">
          Meta <span style={{ color: 'var(--meta)' }}>■</span> Instagram <span style={{ color: 'var(--instagram)' }}>■</span>
        </div>
      </div>
      <div className="bars" role="img" aria-label="Stacked weekly bars of ads running, split into Meta and Instagram">
        {buckets.map((b) => (
          <div key={b.weekEnd.toISOString()} className="bar-col" title={`Week ending ${label(b.weekEnd)}: ${b.meta + b.instagram} ads (${b.instagram} Instagram, ${b.meta} Meta)`}>
            <div className="bar instagram" style={{ height: `${(b.instagram / max) * 100}%` }} />
            <div className="bar meta" style={{ height: `${(b.meta / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="bar-labels" aria-hidden="true">
        {buckets.map((b, i) => <span key={b.weekEnd.toISOString()}>{i % 2 === 1 ? label(b.weekEnd) : ''}</span>)}
      </div>
      <div className="note">Weeks end on the date shown. An ad counts in a week if it ran at any point in it.</div>
    </div>
  );
}

export function Placements({ shares }: { shares: PlacementShare[] }) {
  return (
    <div className="card placements-card">
      <div className="card-title">Where they run</div>
      {shares.map((p) => (
        <div key={p.key} className="place">
          <span className="place-name">{p.label}</span>
          <div className="place-track"><div className={`place-fill ${p.color}`} style={{ width: `${p.pct ?? 0}%` }} /></div>
          <span className="place-pct">{p.pct === null ? '—' : `${p.pct}%`}</span>
        </div>
      ))}
    </div>
  );
}
