import Link from 'next/link';
import { daysRunning, isWinner, platformGroup, type Ad } from '@/lib/metrics';

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export const PAGE_SIZE = 60;

export interface FilterState {
  active: boolean;
  video: boolean;
  winners: boolean;
  limit: number;
}

function href(storeId: string, f: FilterState, override: Partial<FilterState>) {
  const s = { ...f, ...override };
  const p = new URLSearchParams();
  if (s.active) p.set('active', '1');
  if (s.video) p.set('video', '1');
  if (s.winners) p.set('winners', '1');
  if (s.limit > PAGE_SIZE) p.set('limit', String(s.limit));
  const qs = p.toString();
  return `/app/${storeId}${qs ? `?${qs}` : ''}`;
}

function PlayIcon() {
  return (
    <svg aria-hidden="true" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.5">
      <circle cx="12" cy="12" r="10" />
      <path d="M10 8l6 4-6 4z" />
    </svg>
  );
}

function AdCard({ ad, now }: { ad: Ad; now: Date }) {
  const days = daysRunning(ad, now);
  const group = platformGroup(ad.platforms);
  const text = ad.body || ad.title || '';
  return (
    <article className="card ad">
      <div className="thumb">
        {ad.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={ad.thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
        )}
        {ad.videoUrl && (
          <a className="thumb-link" href={ad.videoUrl} target="_blank" rel="noopener noreferrer" aria-label="Open video in a new tab">
            <span className="play"><PlayIcon /></span>
          </a>
        )}
        <span className={`badge plat ${group}`}>{group === 'instagram' ? 'Instagram' : 'Meta'}</span>
        {isWinner(ad, now) && <span className="badge winner">Winner</span>}
      </div>
      <div className="ad-body">
        <div className="ad-stats">
          <span><b>{days ?? '—'}</b> <span className="muted">days</span></span>
          <span><b>{ad.collationCount != null ? `×${ad.collationCount}` : '—'}</b> <span className="muted">copies</span></span>
          <span className={`ad-status ${ad.isActive ? 'on' : 'off'}`}>{ad.isActive ? 'Active' : 'Stopped'}</span>
        </div>
        <p className="ad-copy">{text || '—'}</p>
        <div className="ad-meta">
          Since {ad.startDate ? dateFmt.format(ad.startDate) : '—'}
          {ad.ctaText ? ` · ${ad.ctaText}` : ''}
        </div>
      </div>
    </article>
  );
}

export function AdsGrid({ storeId, ads, total, filters, now }: { storeId: string; ads: Ad[]; total: number; filters: FilterState; now: Date }) {
  const shown = ads.slice(0, filters.limit);
  const buttons = [
    { key: 'active', label: 'Active only' },
    { key: 'video', label: 'Video' },
    { key: 'winners', label: 'Winners 30d+' },
  ] as const;
  return (
    <>
      <div className="ads-head">
        <div className="ads-title">Ads <span>· sorted by days running</span></div>
        <div className="filters">
          {buttons.map((b) => (
            <Link
              key={b.key}
              className="filter"
              aria-pressed={filters[b.key]}
              href={href(storeId, filters, { [b.key]: !filters[b.key], limit: PAGE_SIZE })}
              scroll={false}
            >
              {b.label}
            </Link>
          ))}
        </div>
      </div>
      {ads.length === 0 ? (
        <div className="card empty">{total === 0 ? 'No ads yet.' : 'No ads match these filters.'}</div>
      ) : (
        <div className="grid">
          {shown.map((ad) => <AdCard key={ad.adArchiveId} ad={ad} now={now} />)}
        </div>
      )}
      {ads.length > shown.length && (
        <Link className="more" href={href(storeId, filters, { limit: filters.limit + PAGE_SIZE })} scroll={false}>
          Show more ({ads.length - shown.length} left)
        </Link>
      )}
    </>
  );
}
