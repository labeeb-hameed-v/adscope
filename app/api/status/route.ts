import { ensureSchema } from '@/lib/migrate';
import { NextResponse } from 'next/server';
import { getStatus } from '@/lib/queries';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  await ensureSchema();
  const storeId = new URL(req.url).searchParams.get('storeId') ?? '';
  if (!/^\d+$/.test(storeId)) return NextResponse.json({ error: 'storeId required' }, { status: 400 });
  try {
    return NextResponse.json(await getStatus(storeId), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('status failed', err);
    return NextResponse.json({ error: 'status unavailable' }, { status: 500 });
  }
}
