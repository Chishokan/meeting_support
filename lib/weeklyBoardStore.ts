// 週礼の表の置き場（サーバ専用）。テーブルは supabase/migrations/0010_dept_weekly_boards.sql。
// 中身の形と計算は lib/weeklyBoard.ts。

import { supabaseAdmin } from '@/lib/core/supabase';
import type { BoardRow } from '@/lib/weeklyBoard';

const TABLE = 'dept_weekly_boards';

export function boardStoreReady(): boolean {
  return supabaseAdmin() !== null;
}

type DbRow = { preshare_id: string; campus: string; data: unknown; updated_by: string; updated_at: string };

const toRow = (r: DbRow): BoardRow => ({
  preshareId: String(r.preshare_id),
  campus: String(r.campus ?? ''),
  data: r.data,
  updatedBy: String(r.updated_by ?? ''),
  updatedAt: String(r.updated_at ?? ''),
});

/** その会議の表の行（無ければ空）。 */
export async function listBoardRows(preshareId: string): Promise<BoardRow[]> {
  const db = supabaseAdmin();
  if (!db) throw new Error('not_configured');
  const { data, error } = await db.from(TABLE).select('preshare_id, campus, data, updated_by, updated_at').eq('preshare_id', preshareId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => toRow(r as DbRow));
}

/**
 * 同じ部門の、この会議より前の表（前の週）の行。
 * 開催日が読めればそれより前でいちばん新しい日の会議、読めなければ最後に直された会議。
 */
export async function previousBoardRows(dept: string, preshareId: string, day: string): Promise<BoardRow[]> {
  const db = supabaseAdmin();
  if (!db) throw new Error('not_configured');
  let q = db.from(TABLE).select('preshare_id, meeting_day').eq('dept', dept).neq('preshare_id', preshareId);
  if (day) q = q.lt('meeting_day', day);
  const { data, error } = await q
    .order('meeting_day', { ascending: false, nullsFirst: false })
    .order('updated_at', { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const prevId = data?.[0]?.preshare_id;
  return prevId ? listBoardRows(String(prevId)) : [];
}

/** 1行（部門の部分、または1教室）を保存する。 */
export async function saveBoardRow(p: {
  preshareId: string;
  campus: string;
  dept: string;
  day: string;
  data: unknown;
  by: string;
}): Promise<string> {
  const db = supabaseAdmin();
  if (!db) throw new Error('not_configured');
  const at = new Date().toISOString();
  const { error } = await db.from(TABLE).upsert(
    {
      preshare_id: p.preshareId,
      campus: p.campus,
      dept: p.dept,
      meeting_day: p.day || null,
      data: p.data,
      updated_by: p.by,
      updated_at: at,
    },
    { onConflict: 'preshare_id,campus' },
  );
  if (error) throw new Error(error.message);
  return at;
}

/** 事前共有を削除したときに消す。失敗しても呼び出し元は止めない。 */
export async function deleteBoard(preshareId: string): Promise<void> {
  const db = supabaseAdmin();
  if (!db || !preshareId) return;
  try {
    await db.from(TABLE).delete().eq('preshare_id', preshareId);
  } catch {}
}
