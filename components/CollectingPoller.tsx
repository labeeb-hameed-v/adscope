'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

const MAX_POLLS = 120; // 10 minutes

/** Polls /api/status while ads are being collected and refreshes the page once there is something to show. */
export function CollectingPoller({ storeId }: { storeId: string }) {
  const router = useRouter();
  useEffect(() => {
    let polls = 0;
    let stopped = false;
    const timer = setInterval(async () => {
      if (stopped || ++polls > MAX_POLLS) return clearInterval(timer);
      try {
        const res = await fetch(`/api/status?storeId=${encodeURIComponent(storeId)}`, { cache: 'no-store' });
        if (!res.ok) return;
        const s = (await res.json()) as { adsCount: number; searchStatus: string | null };
        if (s.adsCount > 0 || s.searchStatus === 'done' || s.searchStatus === 'failed') {
          stopped = true;
          clearInterval(timer);
          router.refresh();
        }
      } catch {
        // transient network error: try again on the next tick
      }
    }, 5000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [storeId, router]);
  return null;
}
