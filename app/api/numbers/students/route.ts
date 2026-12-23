import { getSession } from '@/lib/core/auth';
import { ADMIN_CAMPUS } from '@/lib/core/staff';
import { monthEnd } from '@/lib/numberDefaults';
import { hasWeeklyBoard, latestStudents } from '@/lib/weeklyBoard';
import { seedWeeks } from '@/lib/weeklyBoardSeed';
import { boardStoreReady, recentCampusRows } from '@/lib/weeklyBoardStore';

// 数値報告（月次）の「生徒数」（月末・目標）の初期値。週礼の表のうち、対象月の月末まででいちばん新しい人数と予算を教室ごとに返す。
//   GET ?dept=RED個別&period=2026年12月分 → { ok, items: { 京町教室: { day, grades, total, budget } } }
// 見ることができるのは、週礼の表と同じく、その部門の人と管理部門（app/api/dept-minutes/board）。

export const runtime = 'nodejs';
export const maxDuration = 30;

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function GET(req: Request) {
  const session = getSession();
  if (!session) return json({ ok: false, reason: 'unauthorized' }, 401);
  const q = new URL(req.url).searchParams;
  const dept = q.get('dept') ?? '';
  const until = monthEnd(q.get('period') ?? '');
  if (!until || !hasWeeklyBoard(dept)) return json({ ok: false, reason: 'bad_request' }, 400);
  if (session.campus !== dept && session.campus !== ADMIN_CAMPUS) return json({ ok: false, reason: 'forbidden' }, 403);

  try {
    const rows = boardStoreReady() ? await recentCampusRows(dept, until) : [];
    return json({ ok: true, items: latestStudents(dept, rows, seedWeeks(dept), until) });
  } catch (e) {
    console.error('[NUMBERS_STUDENTS]', e instanceof Error ? e.message : String(e));
    return json({ ok: false, reason: 'db' }, 500);
  }
}
