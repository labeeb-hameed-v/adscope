export type DispatchResult = 'dispatched' | 'not_configured' | 'error';

/** Triggers the collect-meta workflow for an App Store id. Never throws. */
export async function dispatchCollection(storeId: string, searchId: number | string): Promise<DispatchResult> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return 'not_configured';
  const repo = process.env.GITHUB_REPO || 'labeeb-hameed-v/adscope';
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/collect-meta.yml/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref: 'main', inputs: { app: storeId, search_id: String(searchId) } }),
      cache: 'no-store',
    });
    if (res.status === 204) return 'dispatched';
    console.error('GitHub dispatch failed', res.status, await res.text().catch(() => ''));
    return 'error';
  } catch (err) {
    console.error('GitHub dispatch error', err);
    return 'error';
  }
}
