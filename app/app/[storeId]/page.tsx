import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { TopBar } from '@/components/TopBar';
import { AppHeader } from '@/components/AppHeader';
import { Kpis } from '@/components/Kpis';
import { Placements, WeeklyChart } from '@/components/Charts';
import { AdsGrid, PAGE_SIZE, type FilterState } from '@/components/AdsGrid';
import { CollectingPoller } from '@/components/CollectingPoller';
import Link from 'next/link';
import { computeKpis, filterAndSortAds, placementShares, weeklyActiveByPlatform } from '@/lib/metrics';
import {
  collectIfNeeded, ensureApp, getAppAds, getAppPages, getApp, getLatestRun, getLatestSearch, getTotalReported,
} from '@/lib/queries';

export const dynamic = 'force-dynamic';

type Params = Promise<{ storeId: string }>;
type Search = Promise<{ tab?: string; active?: string; video?: string; winners?: string; limit?: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { storeId } = await params;
  try {
    const app = /^\d+$/.test(storeId) ? await getApp(storeId) : null;
    return { title: app ? `${app.name} ads — adscope` : 'adscope — see every ad an app is running' };
  } catch {
    return { title: 'adscope — see every ad an app is running' };
  }
}

const BLOCKED = new Set(['captcha', 'login_wall', 'challenge_not_passed']);

function failureMessage(run: { status: string; stopReason: string | null } | null): { title: string; text: string } | null {
  if (!run || run.status === 'ok') return null;
  const reason = run.stopReason ? ` (${run.stopReason})` : '';
  if (BLOCKED.has(run.status)) {
    return { title: 'Meta rate-limited the collector', text: `Meta temporarily blocked us from reading its Ad Library${reason}. Search again in a few minutes.` };
  }
  if (run.status === 'no_ads_found') {
    return { title: 'No ads found', text: `We could not find any Meta ads for this app${reason}. It may not advertise on Meta.` };
  }
  return { title: 'Collection failed', text: `Something went wrong while collecting ads${reason}. Search again in a few minutes.` };
}

export default async function AppPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { storeId } = await params;
  if (!/^\d+$/.test(storeId)) notFound();
  const sp = await searchParams;

  const app = await ensureApp(storeId);
  if (!app) notFound();

  const [ads, pages] = await Promise.all([getAppAds(storeId), getAppPages(storeId)]);
  const configured = !!process.env.GITHUB_TOKEN;
  if (configured) await collectIfNeeded({ app, adsCount: ads.length, pages });

  const tab = sp.tab === 'organic' ? 'organic' : 'ads';
  const tabHref = (t: string) => (t === 'ads' ? `/app/${storeId}` : `/app/${storeId}?tab=${t}`);
  const header = (
    <>
      <AppHeader app={app} page={pages[0] ?? null} />
      <nav className="tabs" aria-label="Ad source">
        <Link className="tab" href={tabHref('ads')} aria-current={tab === 'ads' ? 'page' : undefined}>Ads</Link>
        <Link className="tab" href={tabHref('organic')} aria-current={tab === 'organic' ? 'page' : undefined}>Organic</Link>
      </nav>
    </>
  );

  if (ads.length === 0) {
    const [search, run] = await Promise.all([getLatestSearch(storeId), getLatestRun(storeId)]);
    const failure = failureMessage(run);
    const finished = search?.status === 'done' || search?.status === 'failed';
    let body: React.ReactNode;
    if (failure && (finished || run?.status !== 'ok')) {
      body = <div className="card state"><h2>{failure.title}</h2><p>{failure.text}</p></div>;
    } else if (!configured) {
      body = <div className="card state"><h2>Collection not configured</h2><p>This deployment has no GitHub token set, so ads cannot be collected for new apps yet.</p></div>;
    } else if (finished) {
      body = <div className="card state"><h2>No ads found</h2><p>The collector finished but found no Meta ads for this app.</p></div>;
    } else {
      body = (
        <div className="card state" role="status">
          <div className="spinner" aria-hidden="true" />
          <h2>Collecting ads…</h2>
          <p>Usually 1–2 minutes. This page updates on its own.</p>
          <CollectingPoller storeId={storeId} />
        </div>
      );
    }
    return (
      <>
        <TopBar query={app.name} />
        <main className="page">{header}{tab === 'organic' ? <Organic /> : body}</main>
      </>
    );
  }

  const now = new Date();
  const totalReported = await getTotalReported(storeId);
  const filters: FilterState = {
    active: sp.active === '1',
    video: sp.video === '1',
    winners: sp.winners === '1',
    limit: Math.min(Math.max(Number(sp.limit) || PAGE_SIZE, PAGE_SIZE), 5000),
  };
  const visible = filterAndSortAds(ads, { activeOnly: filters.active, videoOnly: filters.video, winnersOnly: filters.winners }, now);

  return (
    <>
      <TopBar query={app.name} />
      <main className="page">
        {header}
        {tab === 'organic' ? (
          <Organic />
        ) : (
          <>
            <Kpis kpis={computeKpis(ads, now, totalReported)} />
            <div className="row">
              <WeeklyChart data={weeklyActiveByPlatform(ads, now)} />
              <Placements shares={placementShares(ads)} />
            </div>
            <AdsGrid storeId={storeId} ads={visible} total={ads.length} filters={filters} now={now} />
          </>
        )}
      </main>
    </>
  );
}

function Organic() {
  return (
    <div className="card state">
      <h2>Organic TikTok &amp; Instagram posts — coming soon</h2>
      <p>We are adding organic post tracking next.</p>
    </div>
  );
}
