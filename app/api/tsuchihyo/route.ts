import { guard, loadRoster, scopeOf } from '@/lib/tsuchihyo/api';
import { loadAll } from '@/lib/tsuchihyo/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// 通知表：名簿（自分の部門の生徒だけ）・通知表の行・確認待ちの受付を返す（画面側で年度・学期・校舎に絞る）。
export async function GET() {
  const g = guard();
  if ('res' in g) return g.res;
  const [roster, data] = await Promise.all([loadRoster(scopeOf(g.session)), loadAll()]);
  if (!data.ok) return Response.json(data, { status: data.reason === 'not_configured' ? 200 : 502 });
  if (!roster.ok) return Response.json(roster, { status: 502 });
  const ids = new Set(roster.students.map((st) => st.studentId));
  const campuses = new Set(roster.students.map((st) => st.campus));
  return Response.json({
    ok: true,
    students: roster.students,
    noId: roster.noId,
    // 名簿に見えている生徒の行だけ（ほかの部門の生徒の評定は返さない）
    records: data.records.filter((r) => ids.has(r.studentId)),
    intakes: data.intakes.filter((i) => i.status === '確認待ち' && campuses.has(i.campus)),
    fetchedAt: data.fetchedAt,
    backend: data.backend,
  });
}
