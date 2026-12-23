// 週礼の表の置き場（サーバ専用）。テーブルは supabase/migrations/0010_dept_weekly_boards.sql。
// 中身の形と計算は lib/weeklyBoard.ts。
// 複数の人が同時に直しても消し合わないよう、書き込みは版数（rev）を確かめてから行う
//（読んだときの rev のままなら書き、変わっていたら読み直して重ね直す。lib/weeklyBoard.ts の applyOps）。

import { supabaseAdmin } from '@/lib/core/supabase';
import type { BoardRow } from '@/lib/weeklyBoard';

const TABLE = 'dept_weekly_boards';
const COLS = 'preshare_id, campus, dept, meeting_day, data, updated_by, updated_at, rev';

export function boardStoreReady(): boolean {
  return supabaseAdmin() !== null;
}

export type StoredRow = BoardRow & { dept: string; day: string };

type DbRow = {
  preshare_id: string;
  campus: string;
  dept: string;
  meeting_day: string | null;
  data: unknown;
  updated_by: string;
  updated_at: string;
  rev: number | null;
};

const toRow = (r: DbRow): StoredRow => ({
  preshareId: String(r.preshare_id),
  campus: String(r.campus ?? ''),
  dept: String(r.dept ?? ''),
  day: r.meeting_day ? String(r.meeting_day).slice(0, 10) : '',
  data: r.data,
  updatedBy: String(r.updated_by ?? ''),
  updatedAt: String(r.updated_at ?? ''),
  rev: Number(r.rev ?? 1) || 1,
});

function db() {
  const d = supabaseAdmin();
  if (!d) throw new Error('not_configured');
  return d;
}

/** その会議の表の行（無ければ空）。 */
export async function listBoardRows(preshareId: string): Promise<StoredRow[]> {
  const { data, error } = await db().from(TABLE).select(COLS).eq('preshare_id', preshareId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => toRow(r as DbRow));
}

/**
 * 同じ部門の、この会議より前の表（前の週）の行。
 * 開催日が読めればそれより前でいちばん新しい日の会議、読めなければ最後に直された会議。
 */
export async function previousBoardRows(dept: string, preshareId: string, day: string): Promise<StoredRow[]> {
  let q = db().from(TABLE).select('preshare_id, meeting_day').eq('dept', dept).neq('preshare_id', preshareId);
  if (day) q = q.lt('meeting_day', day);
  const { data, error } = await q
    .order('meeting_day', { ascending: false, nullsFirst: false })
    .order('updated_at', { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const prevId = data?.[0]?.preshare_id;
  return prevId ? listBoardRows(String(prevId)) : [];
}

/** 同じ部門の、until（YYYY-MM-DD）までの会議の教室の行を新しい順に（数値報告の生徒数の初期値。直近10週ほど）。 */
export async function recentCampusRows(dept: string, until: string): Promise<StoredRow[]> {
  const { data, error } = await db()
    .from(TABLE)
    .select(COLS)
    .eq('dept', dept)
    .neq('campus', '')
    .lte('meeting_day', until)
    .order('meeting_day', { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => toRow(r as DbRow));
}

/**
 * 1行（部門の部分、または1教室）を書く。expectRev は読んだときの版数（0＝まだ行が無かった）。
 * その間に別の人が書いていたら null を返す（呼び出し元が読み直して重ね直す）。
 */
export async function writeBoardRow(p: {
  preshareId: string;
  campus: string;
  dept: string;
  day: string;
  data: unknown;
  by: string;
  expectRev: number;
}): Promise<StoredRow | null> {
  const at = new Date().toISOString();
  const values = { dept: p.dept, meeting_day: p.day || null, data: p.data, updated_by: p.by, updated_at: at };
  if (p.expectRev === 0) {
    const { data, error } = await db()
      .from(TABLE)
      .insert({ preshare_id: p.preshareId, campus: p.campus, ...values, rev: 1 })
      .select(COLS);
    if (error) {
      if (error.code === '23505') return null; // 先に別の人が行を作った
      throw new Error(error.message);
    }
    return data?.[0] ? toRow(data[0] as DbRow) : null;
  }
  const { data, error } = await db()
    .from(TABLE)
    .update({ ...values, rev: p.expectRev + 1 })
    .eq('preshare_id', p.preshareId)
    .eq('campus', p.campus)
    .eq('rev', p.expectRev)
    .select(COLS);
  if (error) throw new Error(error.message);
  return data?.[0] ? toRow(data[0] as DbRow) : null;
}

/** 事前共有を削除したときに消す。失敗しても呼び出し元は止めない。 */
export async function deleteBoard(preshareId: string): Promise<void> {
  const d = supabaseAdmin();
  if (!d || !preshareId) return;
  try {
    await d.from(TABLE).delete().eq('preshare_id', preshareId);
  } catch {}
}
