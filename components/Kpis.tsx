import { activeCreativesSub, type Kpis as KpiData } from '@/lib/metrics';

const nf = new Intl.NumberFormat('en-US');
const count = (n: number | null) => (n === null ? '—' : nf.format(n));

export function Kpis({ kpis }: { kpis: KpiData }) {
  const tiles = [
    { label: 'Active ads now', value: count(kpis.activeNow), sub: kpis.activeNow === null ? 'not reported yet' : 'in Meta Ad Library' },
    { label: 'Ads seen all time', value: count(kpis.seenAllTime), sub: kpis.seenAllTime === null ? 'not reported yet' : 'in Meta Ad Library' },
    { label: 'Active creatives', value: nf.format(kpis.activeCreatives), sub: activeCreativesSub(kpis.activeStored, kpis.activeNow) },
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
