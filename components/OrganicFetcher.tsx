'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';

const MAX_WAITS = 24; // 2 minutes of waiting on a run started elsewhere

/**
 * Triggers organic collection once, then refreshes so the server component shows the result.
 * If another request already holds the run slot, keeps refreshing until that run finishes.
 */
export function OrganicFetcher({ storeId }: { storeId: string }) {
  const router = useRouter();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    fetch(`/api/organic?storeId=${encodeURIComponent(storeId)}`, { method: 'POST' })
      .then((r) => r.json() as Promise<{ skipped?: string }>)
      .catch(() => ({}) as { skipped?: string })
      .then((res) => {
        router.refresh();
        if (res.skipped === 'locked') {
          let waits = 0;
          timer = setInterval(() => (++waits > MAX_WAITS ? clearInterval(timer) : router.refresh()), 5000);
        }
      });
    return () => clearInterval(timer);
  }, [storeId, router]);
  return null;
}
