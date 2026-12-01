// スキマバイト（門配）の応募画面：自分の応募を取り消す。取り消せるのは、まだ担当が決まっていない（「応募」の）ものだけ。
//   POST { idToken, entryId }
import { lineUserFrom } from '@/lib/monpai/lineAuth';
import { setEntryStatus } from '@/lib/monpai/sukimaStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const me = await lineUserFrom(req, body);
  if (!me) return Response.json({ ok: false, reason: 'line_unauthorized' }, { status: 401 });
  const id = String(body.entryId ?? '').trim();
  if (!id) return Response.json({ ok: false, reason: 'bad_request' }, { status: 400 });
  const r = await setEntryStatus(id, '取消', '本人（応募画面）', { lineUserId: me.userId, onlyFrom: ['応募'] });
  if (!r.ok) return Response.json({ ok: false, reason: r.reason }, { status: r.reason === 'not_found' ? 404 : 502 });
  return Response.json({ ok: true });
}
