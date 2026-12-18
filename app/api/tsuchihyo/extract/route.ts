import { guard, okImage } from '@/lib/tsuchihyo/api';
import { extractRatings } from '@/lib/tsuchihyo/extract';

export const runtime = 'nodejs';
export const maxDuration = 60;

// 職員の取り込み：切り抜いた「評定の表」の画像（JPEG の base64）から9教科の評定を読む。{ image }
export async function POST(req: Request) {
  const g = guard();
  if ('res' in g) return g.res;
  const body = (await req.json().catch(() => ({}))) as { image?: unknown };
  if (!okImage(body.image, 2_500_000)) return Response.json({ ok: false, reason: 'bad_image' }, { status: 400 });
  const r = await extractRatings(body.image);
  return Response.json(r, { status: r.ok ? 200 : r.reason === 'ai_busy' ? 503 : 502 });
}
