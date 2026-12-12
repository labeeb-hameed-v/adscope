'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

const MAX_POLLS = 120; // 10 minutes

/**
 * Polls /api/status every 5s while ads are being collected. Refreshes the page whenever new ads have
 * landed (so batches show up as they arrive) and once more when the collection finishes.
 */
export function CollectingPoller({ storeId, initialAds = 0 }: { storeId: string; initialAds?: number }) {
  const router = useRouter();
  useEffect(() => {
    let polls = 0;
    let stopped = false;
    let seen = initialAds;
    const timer = setInterval(async () => {
      if (stopped || ++polls > MAX_POLLS) return clearInterval(timer);
      try {
        const res = await fetch(`/api/status?storeId=${encodeURIComponent(storeId)}`, { cache: 'no-store' });
        if (!res.ok) return;
        const s = (await res.json()) as { adsCount: number; searchStatus: string | null };
        const finished = s.searchStatus === 'done' || s.searchStatus === 'failed';
        if (s.adsCount !== seen || finished) {
          seen = s.adsCount;
          router.refresh();
        }
        if (finished) {
          stopped = true;
          clearInterval(timer);
        }
      } catch {
        // transient network error: try again on the next tick
      }
    }, 5000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [storeId, initialAds, router]);
  return null;
}
