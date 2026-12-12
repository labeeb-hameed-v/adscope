// App Store id parsing and iTunes lookups. Parsing is pure and unit-tested.

export interface AppInfo {
  storeId: string;
  name: string;
  developer: string | null;
  iconUrl: string | null;
  storeUrl: string | null;
  website: string | null;
  rating: number | null;
  ratingCount: number | null;
  /** 'Free' or a formatted price such as '$4.99'. */
  priceLabel: string | null;
  category: string | null;
  releasedAt: Date | null;
  /** Release date of the current version. */
  updatedAtStore: Date | null;
}

/** Returns an App Store numeric id from a bare id or an App Store / iTunes URL, else null. */
export function parseStoreId(input: string): string | null {
  const q = input.trim();
  if (!q) return null;
  if (/^\d{5,}$/.test(q)) return q;
  if (/^id\d{5,}$/i.test(q)) return q.slice(2);
  const candidate = /^https?:\/\//i.test(q) ? q : /^(apps|itunes)\.apple\.com\//i.test(q) ? `https://${q}` : null;
  if (!candidate) return null;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (!/(^|\.)(apps|itunes)\.apple\.com$/i.test(url.hostname)) return null;
  const m = url.pathname.match(/\/id(\d+)(?:[/?#]|$)/i);
  if (m) return m[1];
  const param = url.searchParams.get('id');
  return param && /^\d+$/.test(param) ? param : null;
}

interface ItunesResult {
  trackId?: number;
  trackName?: string;
  sellerName?: string;
  artistName?: string;
  artworkUrl512?: string;
  artworkUrl100?: string;
  trackViewUrl?: string;
  sellerUrl?: string;
  averageUserRating?: number;
  averageUserRatingForCurrentVersion?: number;
  userRatingCount?: number;
  formattedPrice?: string;
  price?: number;
  currency?: string;
  primaryGenreName?: string;
  releaseDate?: string;
  currentVersionReleaseDate?: string;
}

/** 'Free' or a formatted price, from an iTunes result. */
export function priceLabelOf(r: Pick<ItunesResult, 'formattedPrice' | 'price' | 'currency'>): string | null {
  if (r.formattedPrice) return r.formattedPrice;
  if (typeof r.price !== 'number') return null;
  if (r.price === 0) return 'Free';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: r.currency || 'USD' }).format(r.price);
  } catch {
    return String(r.price);
  }
}

const toDate = (v: string | undefined): Date | null => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

export function toAppInfo(r: ItunesResult): AppInfo | null {
  if (!r.trackId || !r.trackName) return null;
  return {
    storeId: String(r.trackId),
    name: r.trackName,
    developer: r.sellerName ?? r.artistName ?? null,
    iconUrl: r.artworkUrl512 ?? r.artworkUrl100 ?? null,
    storeUrl: r.trackViewUrl ?? null,
    website: r.sellerUrl ?? null,
    rating: typeof (r.averageUserRating ?? r.averageUserRatingForCurrentVersion) === 'number'
      ? Math.round((r.averageUserRating ?? r.averageUserRatingForCurrentVersion ?? 0) * 100) / 100
      : null,
    ratingCount: Number.isFinite(r.userRatingCount) ? (r.userRatingCount as number) : null,
    priceLabel: priceLabelOf(r),
    category: r.primaryGenreName ?? null,
    releasedAt: toDate(r.releaseDate),
    updatedAtStore: toDate(r.currentVersionReleaseDate),
  };
}

async function itunes(url: string): Promise<AppInfo[]> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: ItunesResult[] };
    return (json.results ?? []).map(toAppInfo).filter((a): a is AppInfo => a !== null);
  } catch {
    return [];
  }
}

export async function lookupApp(storeId: string): Promise<AppInfo | null> {
  const results = await itunes(`https://itunes.apple.com/lookup?id=${encodeURIComponent(storeId)}`);
  return results[0] ?? null;
}

export function searchApps(term: string, limit = 5): Promise<AppInfo[]> {
  return itunes(
    `https://itunes.apple.com/search?entity=software&limit=${limit}&term=${encodeURIComponent(term)}`,
  );
}
