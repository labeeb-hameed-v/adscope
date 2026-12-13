import styles from './OrganicTab.module.css';
import { OrganicFetcher } from './OrganicFetcher';
import { proxiedImage } from '@/lib/organic/img';
import { monidConfigured } from '@/lib/organic/monid';
import { getOrganic } from '@/lib/organic/store';
import { formatCount, formatPercent, formatPerWeek } from '@/lib/organic/format';
import { computeOrganicKpis, summarizeCreators } from '@/lib/organic/metrics';
import type { Account, Platform, StoredPost } from '@/lib/organic/types';

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const LABEL: Record<Platform, string> = { tiktok: 'TikTok', instagram: 'Instagram' };

function PlatformIcon({ platform }: { platform: Platform }) {
  return platform === 'tiktok' ? (
    <svg className={`${styles.picon} ${styles.tt}`} viewBox="0 0 24 24" aria-label="TikTok" role="img">
      <path d="M16.6 5.8A4.3 4.3 0 0 1 15.5 3h-3.1v12.4a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.7a5.7 5.7 0 1 0 4.9 5.7V9a7.4 7.4 0 0 0 4.3 1.4V7.3a4.3 4.3 0 0 1-3.2-1.5z" />
    </svg>
  ) : (
    <svg className={`${styles.picon} ${styles.ig}`} viewBox="0 0 24 24" aria-label="Instagram" role="img" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

const profileUrl = (platform: Platform, handle: string) =>
  platform === 'tiktok' ? `https://www.tiktok.com/@${handle}` : `https://www.instagram.com/${handle}/`;

function Avatar({ src, name }: { src: string | null; name: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className={styles.avatar} src={proxiedImage(src) ?? undefined} alt="" referrerPolicy="no-referrer" loading="lazy" />
  ) : (
    <span className={`${styles.avatar} ${styles.avatarFallback}`} aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
  );
}

function AccountCard({ a }: { a: Account }) {
  const verified = a.match === 'website' || a.match === 'bio_link';
  return (
    <a className={`card ${styles.account}`} href={profileUrl(a.platform, a.handle)} target="_blank" rel="noopener noreferrer">
      <Avatar src={a.avatarUrl} name={a.handle} />
      <div className={styles.accountBody}>
        <div className={styles.handleRow}>
          <PlatformIcon platform={a.platform} />
          <b className={styles.handle}>@{a.handle}</b>
        </div>
        <div className={styles.accountStats}>
          <span><b>{formatCount(a.followers)}</b> followers</span>
          <span><b>{formatCount(a.postsCount)}</b> posts</span>
        </div>
        <span className={`${styles.match} ${verified ? styles.verified : styles.unconfirmed}`}>
          {a.match === 'website' ? 'Verified via website' : a.match === 'bio_link' ? 'Verified via bio link' : 'Unconfirmed'}
        </span>
      </div>
    </a>
  );
}

function VideoCard({ p }: { p: StoredPost }) {
  return (
    <a className={`card ${styles.video}`} href={p.url} target="_blank" rel="noopener noreferrer">
      <div className={styles.thumb}>
        {p.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={proxiedImage(p.thumbnailUrl) ?? undefined} alt="" loading="lazy" referrerPolicy="no-referrer" />
        )}
        <span className={styles.thumbPlat}><PlatformIcon platform={p.platform} /></span>
      </div>
      <div className={styles.videoBody}>
        <div className={styles.views}>{formatCount(p.views)} <span>views</span></div>
        <div className={styles.videoStats}>
          <span><b>{formatCount(p.likes)}</b> likes</span>
          <span><b>{formatCount(p.comments)}</b> comments</span>
        </div>
        <div className={styles.muted}>@{p.handle} · {p.postedAt ? dateFmt.format(p.postedAt) : '—'}</div>
      </div>
    </a>
  );
}

export async function OrganicTab({ storeId }: { storeId: string }) {
  if (!monidConfigured()) {
    return (
      <div className="card state">
        <h2>Organic data not configured</h2>
        <p>This deployment has no Monid API key set, so TikTok and Instagram posts cannot be fetched.</p>
      </div>
    );
  }

  let data;
  try {
    data = await getOrganic(storeId);
  } catch (err) {
    console.error('organic load failed', err);
    return (
      <div className="card state">
        <h2>Organic data unavailable</h2>
        <p>Something went wrong while loading organic posts. Try again in a few minutes.</p>
      </div>
    );
  }

    const hasData = data.accounts.length > 0 || data.posts.length > 0;
  if (!hasData) {
    if (data.lastRun && data.lastRun.status !== 'running') {
      return (
        <div className="card state">
          <h2>{data.lastRun.status === 'failed' ? 'Collection failed' : 'No organic presence found'}</h2>
          <p>
            {data.lastRun.status === 'failed'
              ? 'Fetching organic posts failed. Reload in a few minutes to retry.'
              : 'We could not find a TikTok or Instagram account, or creator posts, for this app.'}
          </p>
        </div>
      );
    }
    return (
      <div className="card state" role="status">
        <div className="spinner" aria-hidden="true" />
        <h2>Fetching organic posts…</h2>
        <p>Looking up the app&apos;s TikTok and Instagram accounts. This can take up to a minute.</p>
        <OrganicFetcher storeId={storeId} />
      </div>
    );
  }

  const brandAccounts = data.accounts.filter((a) => a.isBrand);
  const creatorAccounts = new Map(data.accounts.filter((a) => !a.isBrand).map((a) => [`${a.platform}:${a.handle.toLowerCase()}`, a]));
  const kpis = computeOrganicKpis(data.posts);
  const topVideos = data.posts.filter((p) => p.isBrand).slice(0, 24); // already sorted by views
  const creators = summarizeCreators(data.posts).slice(0, 12);

  return (
    <div className={styles.root}>
      <section aria-labelledby="org-accounts">
        <h2 id="org-accounts" className={styles.h2}>Accounts</h2>
        {brandAccounts.length ? (
          <div className={styles.accounts}>{brandAccounts.map((a) => <AccountCard key={`${a.platform}:${a.handle}`} a={a} />)}</div>
        ) : (
          <p className={styles.muted}>No official TikTok or Instagram account found for this app.</p>
        )}
      </section>

      <section className="kpis" aria-label="Organic KPIs">
        <div className="card kpi"><div className="kpi-label">Total views</div><div className="kpi-value">{formatCount(kpis.totalViews)}</div><div className="kpi-sub">last {kpis.postCount} posts</div></div>
        <div className="card kpi"><div className="kpi-label">Avg views / post</div><div className="kpi-value">{formatCount(kpis.avgViews)}</div></div>
        <div className="card kpi"><div className="kpi-label">Posts per week</div><div className="kpi-value">{formatPerWeek(kpis.postsPerWeek)}</div></div>
        <div className="card kpi"><div className="kpi-label">Engagement rate</div><div className="kpi-value">{formatPercent(kpis.engagementRate)}</div><div className="kpi-sub">likes + comments + shares / views</div></div>
      </section>

      <section aria-labelledby="org-top">
        <h2 id="org-top" className={styles.h2}>Top videos</h2>
        {topVideos.length ? (
          <div className={styles.videos}>{topVideos.map((p) => <VideoCard key={`${p.platform}:${p.postId}`} p={p} />)}</div>
        ) : (
          <p className={styles.muted}>No posts could be fetched from the app&apos;s accounts.</p>
        )}
      </section>

      <section aria-labelledby="org-creators">
        <h2 id="org-creators" className={styles.h2}>Creators talking about it</h2>
        {creators.length ? (
          <div className={styles.creators}>
            {creators.map((c) => {
              const acct = creatorAccounts.get(`${c.platform}:${c.handle.toLowerCase()}`);
              return (
                <a key={`${c.platform}:${c.handle}`} className={`card ${styles.creator}`} href={c.topPost.url} target="_blank" rel="noopener noreferrer">
                  <Avatar src={acct?.avatarUrl ?? null} name={c.handle} />
                  <div className={styles.accountBody}>
                    <div className={styles.handleRow}>
                      <PlatformIcon platform={c.platform} />
                      <b className={styles.handle}>@{c.handle}</b>
                    </div>
                    <div className={styles.accountStats}>
                      <span><b>{formatCount(acct?.followers)}</b> followers</span>
                      <span><b>{formatCount(c.topPost.views)}</b> views on top post</span>
                    </div>
                    <div className={`${styles.muted} ${styles.clamp}`}>{c.topPost.caption ?? `View on ${LABEL[c.platform]}`}</div>
                  </div>
                </a>
              );
            })}
          </div>
        ) : (
          <p className={styles.muted}>No creator posts mentioning this app were found.</p>
        )}
      </section>
    </div>
  );
}
