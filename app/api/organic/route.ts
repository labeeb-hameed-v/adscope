import { NextResponse } from 'next/server';
import { collectOrganic } from '@/lib/organic/collect';
import { getOrganic } from '@/lib/organic/store';
import { monidConfigured } from '@/lib/organic/monid';

export const dynamic = 'force-dynamic';
// Organic collection is plain API calls (no browser); Instagram posts alone can take ~40s.
export const maxDuration = 60;

const storeIdOf = (req: Request) => {
  const id = new URL(req.url).searchParams.get('storeId') ?? '';
  return /^\d+$/.test(id) ? id : null;
};

export async function GET(req: Request) {
  const storeId = storeIdOf(req);
  if (!storeId) return NextResponse.json({ error: 'storeId required' }, { status: 400 });
  try {
    const data = await getOrganic(storeId);
    return NextResponse.json({ configured: monidConfigured(), ...data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('organic get failed', err);
    return NextResponse.json({ error: 'organic data unavailable' }, { status: 500 });
  }
}

/** Triggers a collection and waits for it. Duplicate calls within 10 minutes are skipped (see startRun). */
export async function POST(req: Request) {
  const storeId = storeIdOf(req);
  if (!storeId) return NextResponse.json({ error: 'storeId required' }, { status: 400 });
  try {
    return NextResponse.json(await collectOrganic(storeId), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('organic collect failed', err);
    return NextResponse.json({ error: 'organic collection failed' }, { status: 500 });
  }
}
