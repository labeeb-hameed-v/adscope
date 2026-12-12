// Pure helpers for the collector: iTunes result -> apps row, and the "collected recently" rule.

export const FRESH_MS = 24 * 60 * 60 * 1000;

/** 'Free' or a formatted price, from an iTunes result. Null when the result has neither. */
export function priceLabel(r) {
  if (typeof r.formattedPrice === 'string' && r.formattedPrice) return r.formattedPrice;
  if (typeof r.price !== 'number') return null;
  if (r.price === 0) return 'Free';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: r.currency || 'USD' }).format(r.price);
  } catch {
    return String(r.price);
  }
}

const date = (v) => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

/** iTunes lookup/search result -> row for the apps table. Null if it is not a usable app. */
export function appRowFromItunes(r) {
  if (!r?.trackId || !r.trackName) return null;
  const rating = r.averageUserRating ?? r.averageUserRatingForCurrentVersion;
  return {
    store_id: String(r.trackId),
    name: r.trackName,
    developer: r.sellerName ?? r.artistName ?? null,
    icon_url: r.artworkUrl512 ?? r.artworkUrl100 ?? null,
    store_url: r.trackViewUrl ?? null,
    website: r.sellerUrl ?? null,
    rating: typeof rating === 'number' ? Math.round(rating * 100) / 100 : null,
    rating_count: Number.isFinite(r.userRatingCount) ? r.userRatingCount : null,
    price_label: priceLabel(r),
    category: r.primaryGenreName ?? null,
    released_at: date(r.releaseDate),
    updated_at_store: date(r.currentVersionReleaseDate),
  };
}

/** True when a page was collected less than 24h ago and the job does not force a recollect. */
export function isFresh(lastCollectedAt, now, force = false) {
  if (force || !lastCollectedAt) return false;
  return now.getTime() - new Date(lastCollectedAt).getTime() < FRESH_MS;
}
