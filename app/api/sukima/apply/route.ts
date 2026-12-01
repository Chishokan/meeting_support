// スキマバイト（門配）の応募を受け付ける。入り口は採用LINEだけなので、LINE の ID トークンで本人を確かめる。
//   POST { idToken, recordIds, name, kana, affiliation, phone, message }
//     → { ok, added: [門配], message: 採用LINEへ本人のトークから送る文 }
// 選んだ門配は、いま募集中か（中止・報告済み・締め切り・期間外でないか）をサーバで確かめ直す。
import { lineUserFrom } from '@/lib/monpai/lineAuth';
import { applyMessage, validateApply } from '@/lib/monpai/sukima';
import { getOpenSlots, saveApplication } from '@/lib/monpai/sukimaStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const me = await lineUserFrom(req, body);
  if (!me) return Response.json({ ok: false, reason: 'line_unauthorized' }, { status: 401 });
  const v = validateApply(body);
  if (!v.ok) return Response.json({ ok: false, reason: 'invalid', errors: v.errors }, { status: 400 });

  const open = await getOpenSlots();
  if (!open.ok) return Response.json({ ok: false, reason: open.reason }, { status: 502 });
  const picked = open.slots.filter((x) => v.value.recordIds.includes(x.id));
  if (!picked.length) {
    return Response.json({ ok: false, reason: 'closed', errors: ['選んだ回の募集は終わりました。画面を開き直して、ほかの回を選んでください。'] }, { status: 409 });
  }
  const r = await saveApplication({ lineUserId: me.userId, lineName: me.name }, v.value, picked);
  if (!r.ok) return Response.json({ ok: false, reason: r.reason }, { status: 502 });
  console.log('[sukima] apply', picked.length, 'slots', r.added.length, 'new');
  return Response.json({
    ok: true,
    added: picked.filter((x) => r.added.includes(x.id)),
    already: picked.filter((x) => !r.added.includes(x.id)),
    skipped: v.value.recordIds.length - picked.length,
    message: applyMessage(v.value.name, v.value.affiliation, picked, v.value.message),
  });
}
