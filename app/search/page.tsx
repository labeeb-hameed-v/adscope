import { ensureSchema } from '@/lib/migrate';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { TopBar } from '@/components/TopBar';
import { parseStoreId, searchApps } from '@/lib/appstore';
import { ensureApp, getAppAds, getAppPages, recordSearchAndCollect } from '@/lib/queries';
import { getDb } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Search — adscope' };

/** Records the search (and kicks off collection if needed), then returns the app's page path. */
async function openApp(storeId: string, query: string): Promise<string> {
  const app = await ensureApp(storeId);
  if (!app) {
    await getDb()`insert into searches (query, status) values (${query}, 'failed')`;
    return `/search?q=${encodeURIComponent(query)}&notfound=1`;
  }
  const [ads, pages] = await Promise.all([getAppAds(storeId), getAppPages(storeId)]);
  await recordSearchAndCollect({ storeId, query, adsCount: ads.length, pages });
  return `/app/${storeId}`;
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string; notfound?: string; r?: string }> }) {
  await ensureSchema();
  const { q = '', notfound, r } = await searchParams;
  const query = q.trim();
  if (!query) redirect('/');

  // `r` marks the post-record list view so the search is only recorded once per submit.
  if (!notfound && !r) {
    const id = parseStoreId(query);
    if (id) redirect(await openApp(id, query));

    const results = await searchApps(query, 5);
    if (results.length === 0) {
      await getDb()`insert into searches (query, status) values (${query}, 'failed')`;
    } else {
      const exact = results.find((a) => a.name.toLowerCase() === query.toLowerCase());
      if (results.length === 1 || exact) redirect(await openApp((exact ?? results[0]).storeId, query));
      await getDb()`insert into searches (query, status) values (${query}, 'pending')`;
    }
    redirect(`/search?q=${encodeURIComponent(query)}&r=1`);
  }

  const results = notfound ? [] : await searchApps(query, 5);
  return (
    <>
      <TopBar query={query} />
      <main className="page">
        <h1 className="grotesk" style={{ margin: 0, fontSize: 24 }}>Results for “{query}”</h1>
        {results.length === 0 ? (
          <div className="card empty">No apps found. Try another name or paste an App Store link.</div>
        ) : (
          <ul className="card results">
            {results.map((a) => (
              <li key={a.storeId}>
                <Link href={`/app/${a.storeId}`}>
                  {a.iconUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.iconUrl} alt="" width={48} height={48} />
                  )}
                  <span>
                    <div className="name">{a.name}</div>
                    <div className="dev">{a.developer ?? ''}</div>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
