import { guard } from '@/lib/tsuchihyo/api';
import { loadImage } from '@/lib/tsuchihyo/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// 通知表の元画像を返す（確認画面・一覧から開く）。?id=<Drive のファイルID>
// 画像は限定共有フォルダにあり、職員のブラウザからは直接開けないので、ここを通す。
export async function GET(req: Request) {
  const g = guard();
  if ('res' in g) return g.res;
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!/^[\w.:-]{5,200}$/.test(id)) return Response.json({ ok: false, reason: 'bad_id' }, { status: 400 });
  const r = await loadImage(id);
  if (!r.ok) return Response.json(r, { status: r.reason === 'not_found' ? 404 : 502 });
  return new Response(Buffer.from(r.base64, 'base64'), {
    headers: { 'Content-Type': r.mimeType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}
