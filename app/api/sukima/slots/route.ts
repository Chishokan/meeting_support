// スキマバイト（門配）の応募画面：募集中の門配の一覧。ログインなしで読める（出すのは日付・時間・地区・学校だけ）。
//   GET … { slots: [{ id, date, week, time, district, school }], window: { from, to } }
import { getOpenSlots } from '@/lib/monpai/sukimaStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET() {
  const r = await getOpenSlots();
  if (!r.ok) return Response.json({ ok: false, reason: r.reason, slots: [] }, { status: 502 });
  return Response.json({ ok: true, slots: r.slots, window: r.window }, { headers: { 'Cache-Control': 'no-store' } });
}
