import { getSession } from '@/lib/core/auth';
import { isEmployeeRole } from '@/lib/roleAccess';
import { sheetDepts } from '@/lib/scheduleSheet';
import { loadSchedule } from '@/lib/scheduleStore';

export const runtime = 'nodejs';
export const maxDuration = 30;

// ダッシュボードのカレンダーに重ねる、月間スケジュール一覧（スプレッドシート）の予定。
//   GET            … 予定と部門の一覧（5分ためておいたもの）
//   GET ?fresh=1   … ためておいたものを使わずに読み直す（［最新にする］）
// 社員だけ。スタッフ（講師・アルバイト）は middleware でも止まる（/api/schedule はスタッフに開いていない）。
// 人事・開発などの予定も入るため。スタッフのカレンダーには、これまでどおり要項（講座）だけが出る。

export async function GET(req: Request) {
  const session = getSession();
  if (!session) return Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
  if (!isEmployeeRole(session.role)) return Response.json({ ok: false, reason: 'forbidden' }, { status: 403 });
  const fresh = new URL(req.url).searchParams.get('fresh') === '1';
  const r = await loadSchedule({ fresh });
  if (!r.ok) return Response.json({ ok: false, reason: r.reason, events: [], depts: [] });
  return Response.json(
    { ok: true, events: r.events, depts: sheetDepts(r.events), fetchedAt: r.fetchedAt },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
