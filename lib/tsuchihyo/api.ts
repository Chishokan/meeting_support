// 通知表の API で共通に使う、ログインと部門の確認・名簿の読み込み。サーバ専用。

import { getSession, type Session } from '@/lib/core/auth';
import { loadAll as loadEvent } from '@/lib/eventList/store';
import { CAMPUS_NAMES } from '@/lib/moshi/model';
import { canUseTsuchihyo, tsuScope, TSU_ROSTER_DEPTS } from './access';
import { GRADES, type TsuStudent } from './model';

/** ログインしていて、使える部門（./access.ts）の職員なら Session。そうでなければ返す Response。 */
export function guard(): { session: Session } | { res: Response } {
  const session = getSession();
  if (!session) return { res: Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 }) };
  if (!canUseTsuchihyo(session.campus)) return { res: Response.json({ ok: false, reason: 'forbidden' }, { status: 403 }) };
  return { session };
}

export type Roster = { ok: true; students: TsuStudent[]; noId: number } | { ok: false; reason: string };

/**
 * 名簿（スプレッドシート「中等部名簿」）から、通知表を集める生徒を読む。
 * イベント申込管理と同じ読み込み（lib/eventList/store.ts → apps_script/event.gs）を使い、生徒の分だけを取り出す
 * （申込フォームの回答・声掛けの記録はここで捨てる。画面には渡さない）。
 * 対象：TSU_ROSTER_DEPTS の部門・中等部の4校舎（lib/moshi/model.ts の CAMPUS_NAMES。県中・RED は入れない）・中1〜中3・student_id のある生徒。scope があればその部門だけ。
 * noId は、対象なのに student_id が無くて外した人数（画面に知らせる）。
 */
export async function loadRoster(scope: string | null): Promise<Roster> {
  const ev = await loadEvent();
  if (!ev.ok) return { ok: false, reason: `roster_${ev.reason}` };
  const target = ev.students.filter((st) =>
    TSU_ROSTER_DEPTS.includes(st.dept) && CAMPUS_NAMES.includes(st.campus) && (!scope || st.dept === scope) && (GRADES as readonly string[]).includes(st.grade) && !st.added);
  const students = target.filter((st) => st.studentId)
    .map((st): TsuStudent => ({ studentId: st.studentId, dept: st.dept, campus: st.campus, school: st.school, grade: st.grade, name: st.name }));
  return { ok: true, students, noId: target.length - students.length };
}

export function scopeOf(session: Session): string | null {
  return tsuScope(session.campus);
}

/** 画像（base64 の JPEG）の大きさを確かめる。max はバイト。 */
export function okImage(v: unknown, max: number): v is string {
  return typeof v === 'string' && v.length > 100 && v.length <= Math.ceil(max * 4 / 3) + 4 && /^[A-Za-z0-9+/]+=*$/.test(v.slice(0, 200));
}
