import type { Kpis as KpiData } from '@/lib/metrics';

const nf = new Intl.NumberFormat('en-US');

export function Kpis({ kpis }: { kpis: KpiData }) {
  const tiles = [
    { label: 'Active ads now', value: nf.format(kpis.activeNow), sub: 'on Meta' },
    { label: 'Ads seen all time', value: nf.format(kpis.seenAllTime), sub: 'in Meta Ad Library' },
    { label: 'New this week', value: nf.format(kpis.newThisWeek), sub: 'creative testing pace' },
    { label: 'Longest running', value: kpis.longestRunningDays === null ? '—' : `${nf.format(kpis.longestRunningDays)} d`, sub: 'top winner' },
    { label: 'Most scaled creative', value: kpis.mostScaled === null ? '—' : `×${kpis.mostScaled}`, sub: kpis.mostScaled === null ? 'no data' : `same creative, ${kpis.mostScaled} ads` },
    { label: 'Est. monthly spend', value: '—', sub: 'estimate coming' },
  ];
  return (
    <div className="kpis">
      {tiles.map((t) => (
        <div key={t.label} className="card kpi">
          <div className="kpi-label">{t.label}</div>
          <div className="kpi-value">{t.value}</div>
          <div className="kpi-sub">{t.sub}</div>
        </div>
      ))}
    </div>
  );
}
