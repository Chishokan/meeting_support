// スキマバイト（門配）の応募の保存期間切れの削除：門配の日付から365日たった応募と、応募が残っていない応募者。
// 呼び方は適性検査の /api/aptitude/purge と同じ：
//   - Vercel Cron（vercel.json）が毎日叩く。Vercel は Authorization: Bearer <CRON_SECRET> を付けて来る
//   - 管理部門がログインした状態でブラウザから開いても動く
import { timingSafeEqual } from 'crypto';
import { getSession } from '@/lib/core/auth';
import { canEditMaster } from '@/lib/monpai/model';
import { purgeSukima } from '@/lib/monpai/sukimaStore';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET || '';
  if (!secret) return false;
  const h = req.headers.get('authorization') || '';
  const given = h.startsWith('Bearer ') ? h.slice(7) : '';
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  const s = getSession();
  if (!(s && canEditMaster(s.campus)) && !cronAuthorized(req)) {
    return Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
  }
  const r = await purgeSukima();
  try { console.log('[sukima purge]', JSON.stringify(r)); } catch {}
  return Response.json(r, { status: r.ok ? 200 : 502 });
}
