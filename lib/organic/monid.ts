// Server-only: reads MONID_API_KEY. Never import from a client component.
const BASE = 'https://api.monid.ai';
const POLL_MS = 2000;

export type MonidError = 'not_configured' | 'not_found' | 'rate_limited' | 'timeout' | 'failed';
export type MonidResult<T> = { ok: true; data: T; runId: string } | { ok: false; error: MonidError; message: string };

interface RunResponse {
  runId?: string;
  status?: string;
  output?: unknown;
  providerResponse?: { httpStatus?: number; error?: unknown };
  message?: string;
}

export const monidConfigured = () => !!process.env.MONID_API_KEY;

async function call(path: string, init: RequestInit, signal: AbortSignal): Promise<{ status: number; body: RunResponse }> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    signal,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${process.env.MONID_API_KEY}`,
      'Content-Type': 'application/json',
    },
  });
  const body = (await res.json().catch(() => ({}))) as RunResponse;
  return { status: res.status, body };
}

/** Maps a finished run (or a non-2xx reply) to a typed result. */
export function interpretRun<T>(status: number, body: RunResponse): MonidResult<T> {
  const upstream = body.providerResponse?.httpStatus;
  if (status === 429 || upstream === 429) return { ok: false, error: 'rate_limited', message: 'Monid rate limit reached' };
  if (status === 404 || upstream === 404) return { ok: false, error: 'not_found', message: 'Nothing found for this input' };
  if (status === 408) return { ok: false, error: 'timeout', message: 'Monid run timed out' };
  if (status >= 400) return { ok: false, error: 'failed', message: body.message ?? `Monid HTTP ${status}` };
  if (body.status && body.status !== 'COMPLETED') return { ok: false, error: 'failed', message: `Run ${body.status}` };
  if (upstream && upstream >= 400) return { ok: false, error: 'failed', message: `Provider HTTP ${upstream}` };
  if (body.output == null) return { ok: false, error: 'not_found', message: 'Run returned no output' };
  return { ok: true, data: body.output as T, runId: body.runId ?? '' };
}

/**
 * Runs a Monid endpoint and polls until it is final. /v1/run answers synchronously for fast endpoints and
 * returns status RUNNING for slow ones (e.g. Instagram posts, ~25-40s); those are polled via GET /v1/runs/:id.
 */
export async function monidRun<T>(
  endpoint: string,
  body: Record<string, unknown>,
  opts: { provider?: string; timeoutMs?: number } = {},
): Promise<MonidResult<T>> {
  if (!monidConfigured()) return { ok: false, error: 'not_configured', message: 'MONID_API_KEY is not set' };
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const ctrl = new AbortController();
  const deadline = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let { status, body: run } = await call(
      '/v1/run',
      { method: 'POST', body: JSON.stringify({ provider: opts.provider ?? 'sft', endpoint, input: { body } }) },
      ctrl.signal,
    );
    while (status < 400 && run.runId && (run.status === 'RUNNING' || run.status === 'QUEUED' || run.status === 'PENDING')) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      ({ status, body: run } = await call(`/v1/runs/${run.runId}`, { method: 'GET' }, ctrl.signal));
    }
    return interpretRun<T>(status, run);
  } catch (err) {
    if (ctrl.signal.aborted) return { ok: false, error: 'timeout', message: `No result within ${timeoutMs / 1000}s` };
    return { ok: false, error: 'failed', message: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(deadline);
  }
}
