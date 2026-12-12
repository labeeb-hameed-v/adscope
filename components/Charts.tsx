import { PLATFORMS, type PlacementShare, type WeeklyPlatformSeries } from '@/lib/metrics';
import { PlatformLines } from './PlatformLines';

export function WeeklyChart({ data }: { data: WeeklyPlatformSeries }) {
  const platforms = PLATFORMS.filter((p) => data.series[p.key].some((n) => n > 0));
  return (
    <div className="card chart-card">
      <PlatformLines
        weeks={data.weeks.map((w) => ({ label: w.label }))}
        lines={platforms.map((p) => ({ key: p.key, label: p.label, color: p.color, values: data.series[p.key] }))}
      />
      <div className="note">Weeks end on the date shown. An ad counts in a week if it ran at any point in it; an ad on several platforms counts once in each line.</div>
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
          <div className="place-track"><div className="place-fill" style={{ width: `${p.pct ?? 0}%`, background: p.color }} /></div>
          <span className="place-pct">{p.pct === null ? '—' : `${p.pct}%`}</span>
        </div>
      ))}
    </div>
  );
}
