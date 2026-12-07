import { getSession } from '@/lib/core/auth';
import { ADMIN_CAMPUS } from '@/lib/core/staff';
import { meetingDay } from '@/lib/deptMinutesPreshare';
import { listPreshareRows } from '@/lib/deptMinutesPreshareGas';
import {
  applyOps,
  boardCampuses,
  boardFromRows,
  cleanEntry,
  cleanOps,
  cleanShared,
  emptyEntry,
  hasWeeklyBoard,
  startingBoards,
  type CampusEntry,
} from '@/lib/weeklyBoard';
import { seedWeeks } from '@/lib/weeklyBoardSeed';
import {
  boardStoreReady,
  listBoardRows,
  previousBoardRows,
  writeBoardRow,
  type StoredRow,
} from '@/lib/weeklyBoardStore';

// 週礼の表（事前共有に付ける、教室ごとの生徒数と KKTS チェック）。中身の形は lib/weeklyBoard.ts。
//   GET ?id=事前共有ID … その会議の表。まだ無ければ、前の週の表から作った初期値（saved:false）を返す。
//                        前の週の表（増減を出すため）も prev として返す
//   GET ?id=…&poll=1   … 保存されている行だけ（ほかの人の直しを画面へ映すため、数秒ごとに呼ぶ。軽くしてある）
//   PUT { id, campus, ops } … 1教室の、直したセルだけ（lib/weeklyBoard.ts の BoardOp）。最新の行に重ねて保存する。
//                             同じセルを別の人が先に変えていたら、そのセルは保存せず conflicts で返す
//   PUT { id, campus: '', data, baseRev } … KKTS の項目（部門で1つ）。baseRev が最新でなければ conflict で返す
// 見る・直すことができるのは、その会議の部門の人と管理部門。

export const runtime = 'nodejs';
export const maxDuration = 30;

const json = (body: unknown, status = 200) => Response.json(body, { status });

function allowed(who: { campus: string }, dept: string): boolean {
  return who.campus === dept || who.campus === ADMIN_CAMPUS;
}

// 会議の部門と開催日。表の行があればそこから（Apps Script を呼ばずに済む）、無ければ事前共有から読む。
async function meetingOf(id: string, rows: StoredRow[]): Promise<{ dept: string; day: string } | Response> {
  if (rows.length > 0) return { dept: rows[0].dept, day: rows[0].day };
  const r = await listPreshareRows();
  if (!r.ok) return json({ ok: false, reason: r.reason }, r.status);
  const row = r.items.find((x) => x.id === id);
  if (!row) return json({ ok: false, reason: 'not_found' }, 404);
  return { dept: row.campus, day: meetingDay(row.date, row.ts) };
}

// 保存していない教室・項目に見せる値と、前の週の表（アプリに保存した表と、スプレッドシートから写した週から決める）。
async function starting(dept: string, id: string, day: string) {
  const prevRows = await previousBoardRows(dept, id, day);
  const saved = prevRows.length > 0 ? { day: prevRows[0].day, board: boardFromRows(dept, prevRows) } : null;
  return startingBoards(saved, seedWeeks(dept), day);
}

const editedOf = (r: StoredRow) => ({ by: r.updatedBy, at: r.updatedAt, rev: r.rev });

export async function GET(req: Request) {
  const session = getSession();
  if (!session) return json({ ok: false, reason: 'unauthorized' }, 401);
  const url = new URL(req.url);
  const id = url.searchParams.get('id') ?? '';
  if (!id) return json({ ok: false, reason: 'bad_request' }, 400);
  if (!boardStoreReady()) return json({ ok: false, reason: 'not_configured' }, 503);

  try {
    const rows = await listBoardRows(id);
    if (url.searchParams.get('poll')) {
      if (rows.length > 0 && !allowed(session, rows[0].dept)) return json({ ok: false, reason: 'forbidden' }, 403);
      const out: Record<string, { data: unknown; by: string; at: string; rev: number }> = {};
      for (const r of rows) out[r.campus] = { data: r.campus ? cleanEntry(r.data) : cleanShared(r.data), ...editedOf(r) };
      return json({ ok: true, rows: out });
    }

    const m = await meetingOf(id, rows);
    if (m instanceof Response) return m;
    if (!hasWeeklyBoard(m.dept)) return json({ ok: false, reason: 'no_board' }, 404);
    if (!allowed(session, m.dept)) return json({ ok: false, reason: 'forbidden' }, 403);

    const start = await starting(m.dept, id, m.day);
    const prev = start.prev;
    const saved = rows.length > 0;
    // まだ誰も触っていない教室・KKTS の項目は、前の週から引き継いだ値（またはスプレッドシートから写した値）を見せる
    const init = start.init ?? boardFromRows(m.dept, []);
    const mine = boardFromRows(m.dept, rows);
    const has = new Set(rows.map((r) => r.campus));
    const board = {
      shared: has.has('') ? mine.shared : init.shared,
      campuses: Object.fromEntries(boardCampuses(m.dept).map((c) => [c, has.has(c) ? mine.campuses[c] : init.campuses[c] ?? emptyEntry()])),
    };
    const edited = Object.fromEntries(rows.map((r) => [r.campus, editedOf(r)]));
    return json({ ok: true, dept: m.dept, campuses: boardCampuses(m.dept), board, prev, saved, edited });
  } catch (e) {
    console.error('[WEEKLY_BOARD]', e instanceof Error ? e.message : String(e));
    return json({ ok: false, reason: 'db' }, 500);
  }
}

export async function PUT(req: Request) {
  const session = getSession();
  if (!session) return json({ ok: false, reason: 'unauthorized' }, 401);
  const body = await req.json().catch(() => ({}));
  const id = String(body?.id ?? '');
  const campus = String(body?.campus ?? '');
  if (!id) return json({ ok: false, reason: 'bad_request' }, 400);
  if (!boardStoreReady()) return json({ ok: false, reason: 'not_configured' }, 503);

  try {
    let rows = await listBoardRows(id);
    const m = await meetingOf(id, rows);
    if (m instanceof Response) return m;
    if (!hasWeeklyBoard(m.dept)) return json({ ok: false, reason: 'no_board' }, 404);
    if (!allowed(session, m.dept)) return json({ ok: false, reason: 'forbidden' }, 403);
    if (campus && !boardCampuses(m.dept).includes(campus)) return json({ ok: false, reason: 'bad_campus' }, 400);

    // ---- KKTS の項目（部門で1つ）：まるごと差し替え。読んだときから誰かが直していたら競合 ----
    if (!campus) {
      const data = cleanShared(body?.data);
      const cur = rows.find((r) => r.campus === '');
      const baseRev = Number(body?.baseRev ?? 0) || 0;
      const conflict = () =>
        json({ ok: false, reason: 'conflict', current: cur ? { data: cleanShared(cur.data), ...editedOf(cur) } : null }, 409);
      if ((cur?.rev ?? 0) !== baseRev) return conflict();
      const written = await writeBoardRow({ preshareId: id, campus: '', dept: m.dept, day: m.day, data, by: session.name, expectRev: baseRev });
      if (!written) {
        rows = await listBoardRows(id);
        return json({ ok: false, reason: 'conflict', current: (() => { const c = rows.find((r) => r.campus === ''); return c ? { data: cleanShared(c.data), ...editedOf(c) } : null; })() }, 409);
      }
      return json({ ok: true, campus: '', data: cleanShared(written.data), edited: editedOf(written), conflicts: [] });
    }

    // ---- 教室の行：直したセルだけを、最新の行に重ねる ----
    const ops = cleanOps(body?.ops);
    let init: CampusEntry | null = null; // 行がまだ無いときの土台（前の週から引き継いだ値）
    for (let attempt = 0; attempt < 4; attempt++) {
      const cur = rows.find((r) => r.campus === campus);
      let base: CampusEntry;
      if (cur) base = cleanEntry(cur.data);
      else {
        if (!init) {
          init = (await starting(m.dept, id, m.day)).init?.campuses[campus] ?? emptyEntry();
        }
        base = init;
      }
      const r = applyOps(base, ops);
      if (r.applied.length === 0) {
        return json({ ok: true, campus, data: base, edited: cur ? editedOf(cur) : null, conflicts: r.conflicts });
      }
      const written = await writeBoardRow({
        preshareId: id, campus, dept: m.dept, day: m.day, data: r.entry, by: session.name, expectRev: cur?.rev ?? 0,
      });
      if (written) return json({ ok: true, campus, data: cleanEntry(written.data), edited: editedOf(written), conflicts: r.conflicts });
      rows = await listBoardRows(id); // 同時に誰かが書いた。読み直して重ね直す
    }
    return json({ ok: false, reason: 'busy' }, 503);
  } catch (e) {
    console.error('[WEEKLY_BOARD_SAVE]', e instanceof Error ? e.message : String(e));
    return json({ ok: false, reason: 'db' }, 500);
  }
}
