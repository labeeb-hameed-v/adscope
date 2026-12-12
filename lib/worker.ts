export type DispatchResult = 'dispatched' | 'not_configured' | 'error';

const TIMEOUT_MS = 3000;

/**
 * Asks the collector worker (Render) to collect an app. Never throws.
 * On any failure the search stays 'pending' and the worker's own poll picks it up.
 */
export async function dispatchCollection(storeId: string, searchId: number | string): Promise<DispatchResult> {
  const base = process.env.WORKER_URL?.trim().replace(/\/+$/, '');
  const secret = process.env.WORKER_SECRET;
  if (!base || !secret) return 'not_configured';
  try {
    const res = await fetch(`${base}/collect`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ storeId, searchId: Number(searchId) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    if (res.status === 202) return 'dispatched';
    console.error('Worker dispatch failed', res.status);
    return 'error';
  } catch (err) {
    console.error('Worker dispatch error', err);
    return 'error';
  }
}

export const workerConfigured = () => !!process.env.WORKER_URL?.trim() && !!process.env.WORKER_SECRET;
