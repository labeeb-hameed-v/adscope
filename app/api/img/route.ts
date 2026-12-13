import { isAllowedImageUrl } from '@/lib/organic/img';

export async function GET(req: Request) {
  const url = new URL(req.url).searchParams.get('u') ?? '';
  if (!isAllowedImageUrl(url)) return new Response('bad url', { status: 400 });
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } }).catch(() => null);
  const type = res?.headers.get('content-type') ?? '';
  if (!res?.ok || !type.startsWith('image/')) return new Response('upstream failed', { status: 502 });
  return new Response(res.body, {
    headers: { 'content-type': type, 'cache-control': 'public, max-age=86400, s-maxage=86400' },
  });
}
