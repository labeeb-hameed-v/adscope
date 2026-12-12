import type { AppPage, AppRow } from '@/lib/queries';
import { relativeTime, reviewsLabel } from '@/lib/format';

const svg = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

function FacebookIcon() {
  return <svg {...svg}><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" /></svg>;
}
// Instagram, X and TikTok are drawn but only rendered once a URL is available for them.
export function InstagramIcon() {
  return <svg {...svg}><rect x="2" y="2" width="20" height="20" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="0.6" /></svg>;
}
export function XIcon() {
  return <svg {...svg}><path d="M4 4l16 16M20 4L4 20" /></svg>;
}
export function TikTokIcon() {
  return <svg {...svg}><path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5" /><path d="M14 3c.4 2.6 2 4.2 5 4.5" /></svg>;
}

/** Compact store facts (category, rating, price, last update); only what exists. */
function storeFacts(app: AppRow, now: Date): React.ReactNode[] {
  const facts: React.ReactNode[] = [];
  if (app.category) facts.push(app.category);
  if (app.rating != null) {
    facts.push(
      <>
        <span className="star" aria-hidden="true">★</span> {app.rating.toFixed(1)}
        {app.ratingCount != null && <span className="muted"> ({reviewsLabel(app.ratingCount)})</span>}
      </>,
    );
  }
  if (app.priceLabel) facts.push(app.priceLabel);
  if (app.updatedAtStore) facts.push(`Updated ${relativeTime(app.updatedAtStore, now)}`);
  return facts;
}

export function AppHeader({ app, page, now }: { app: AppRow; page: AppPage | null; now: Date }) {
  const facts = storeFacts(app, now);
  const facebookUrl = page ? page.profileUri || `https://facebook.com/${page.pageId}` : null;
  const links: { label: string; href: string; icon: React.ReactNode }[] = [];
  if (facebookUrl) links.push({ label: 'Facebook', href: facebookUrl, icon: <FacebookIcon /> });

  return (
    <div className="app-head">
      {app.iconUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="app-icon" src={app.iconUrl} alt="" width={64} height={64} />
      ) : (
        <div className="app-icon" />
      )}
      <div className="app-meta">
        <h1>{app.name}</h1>
        {facts.length > 0 && (
          <div className="app-facts">
            {facts.map((f, i) => <span key={i}>{f}</span>)}
          </div>
        )}
        <div className="app-sub">
          App Store id{app.storeId}
          {page ? ` · Meta page ${page.pageId}` : ''}
        </div>
      </div>
      {links.length > 0 && (
        <div className="social">
          {links.map((l) => (
            <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" aria-label={l.label} title={l.label}>
              {l.icon}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
