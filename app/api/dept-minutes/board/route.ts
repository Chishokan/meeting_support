import { getSession } from '@/lib/core/auth';
import { ADMIN_CAMPUS } from '@/lib/core/staff';
import { meetingDay } from '@/lib/deptMinutesPreshare';
import { listPreshareRows } from '@/lib/deptMinutesPreshareGas';
import {
  boardCampuses,
  boardFromRows,
  carryOver,
  cleanEntry,
  cleanShared,
  hasWeeklyBoard,
} from '@/lib/weeklyBoard';
import { boardStoreReady, listBoardRows, previousBoardRows, saveBoardRow } from '@/lib/weeklyBoardStore';

// 週礼の表（事前共有に付ける、教室ごとの生徒数と KKTS チェック）。中身の形は lib/weeklyBoard.ts。
//   GET ?id=事前共有ID … その会議の表。まだ無ければ、前の週の表から作った初期値（saved:false）を返す。
//                        前の週の表（増減を出すため）も prev として返す
//   PUT { id, campus, data } … 1教室ぶん（campus が空なら、部門で1つの KKTS の項目）を保存する
// 見る・直すことができるのは、その会議の部門の人と管理部門。

export const runtime = 'nodejs';
export const maxDuration = 30;

async function findPreshare(id: string) {
  const r = await listPreshareRows();
  if (!r.ok) return { error: Response.json({ ok: false, reason: r.reason }, { status: r.status }) } as const;
  const row = r.items.find((x) => x.id === id);
  if (!row) return { error: Response.json({ ok: false, reason: 'not_found' }, { status: 404 }) } as const;
  return { row } as const;
}

function allowed(who: { campus: string }, dept: string): boolean {
  return who.campus === dept || who.campus === ADMIN_CAMPUS;
}

export async function GET(req: Request) {
  const session = getSession();
  if (!session) return Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!id) return Response.json({ ok: false, reason: 'bad_request' }, { status: 400 });
  if (!boardStoreReady()) return Response.json({ ok: false, reason: 'not_configured' }, { status: 503 });

  const f = await findPreshare(id);
  if ('error' in f) return f.error;
  const dept = f.row.campus;
  if (!hasWeeklyBoard(dept)) return Response.json({ ok: false, reason: 'no_board' }, { status: 404 });
  if (!allowed(session, dept)) return Response.json({ ok: false, reason: 'forbidden' }, { status: 403 });

  try {
    const day = meetingDay(f.row.date, f.row.ts);
    const [rows, prevRows] = await Promise.all([listBoardRows(id), previousBoardRows(dept, id, day)]);
    const prev = prevRows.length > 0 ? boardFromRows(dept, prevRows) : null;
    const saved = rows.length > 0;
    let board = saved ? boardFromRows(dept, rows) : prev ? carryOver(prev) : boardFromRows(dept, []);
    if (saved && prev) {
      // 保存済みの表でも、まだ誰も触っていない教室・KKTS の項目は前の週から引き継いで見せる
      const init = carryOver(prev);
      const has = new Set(rows.map((r) => r.campus));
      board = {
        shared: has.has('') ? board.shared : init.shared,
        campuses: Object.fromEntries(
          boardCampuses(dept).map((c) => [c, has.has(c) ? board.campuses[c] : init.campuses[c] ?? board.campuses[c]]),
        ),
      };
    }
    const edited = Object.fromEntries(rows.map((r) => [r.campus, { by: r.updatedBy, at: r.updatedAt }]));
    return Response.json({ ok: true, dept, campuses: boardCampuses(dept), board, prev, saved, edited });
  } catch (e) {
    console.error('[WEEKLY_BOARD]', e instanceof Error ? e.message : String(e));
    return Response.json({ ok: false, reason: 'db' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const session = getSession();
  if (!session) return Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const id = String(body?.id ?? '');
  const campus = String(body?.campus ?? '');
  if (!id) return Response.json({ ok: false, reason: 'bad_request' }, { status: 400 });
  if (!boardStoreReady()) return Response.json({ ok: false, reason: 'not_configured' }, { status: 503 });

  const f = await findPreshare(id);
  if ('error' in f) return f.error;
  const dept = f.row.campus;
  if (!hasWeeklyBoard(dept)) return Response.json({ ok: false, reason: 'no_board' }, { status: 404 });
  if (!allowed(session, dept)) return Response.json({ ok: false, reason: 'forbidden' }, { status: 403 });
  if (campus && !boardCampuses(dept).includes(campus)) return Response.json({ ok: false, reason: 'bad_campus' }, { status: 400 });

  const data = campus ? cleanEntry(body?.data) : cleanShared(body?.data);
  try {
    const at = await saveBoardRow({ preshareId: id, campus, dept, day: meetingDay(f.row.date, f.row.ts), data, by: session.name });
    return Response.json({ ok: true, data, edited: { by: session.name, at } });
  } catch (e) {
    console.error('[WEEKLY_BOARD_SAVE]', e instanceof Error ? e.message : String(e));
    return Response.json({ ok: false, reason: 'db' }, { status: 500 });
  }
}
