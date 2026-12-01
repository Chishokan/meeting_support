// スキマバイト（門配）の応募画面：自分（LINE のアカウント）の前回の入力と、最近の応募。
//   GET（Authorization: Bearer <LINE の ID トークン>） … { person, entries }
import { lineUserFrom } from '@/lib/monpai/lineAuth';
import { getPerson } from '@/lib/monpai/sukimaStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req: Request) {
  const me = await lineUserFrom(req);
  if (!me) return Response.json({ ok: false, reason: 'line_unauthorized' }, { status: 401 });
  const r = await getPerson(me.userId);
  if (!r.ok) return Response.json({ ok: false, reason: r.reason }, { status: 502 });
  // 電話番号は画面の入力欄に戻すためだけに返す（本人のトークンでしか読めない）
  const p = r.person;
  return Response.json({
    ok: true,
    lineName: me.name,
    person: p ? { name: p.name, kana: p.kana, affiliation: p.affiliation, phone: p.phone } : null,
    entries: r.entries.map((e) => ({ id: e.id, recordId: e.recordId, date: e.date, time: e.time, district: e.district, school: e.school, status: e.status })),
  });
}
