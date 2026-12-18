// 通知表（成績管理 /tsuchihyo）を使える部門。メニュー（components/Sidebar.tsx）・画面・API で使う。
// ★生徒の氏名と通知表の評定・画像を扱うので、管理部門（総務・人事・支援・管理）と小中等部の職員だけが開ける。
//   小中等部の職員には小中等部の生徒だけを返す（tsuScope。API で絞る）。管理部門は対象の部門ぜんぶ。
// ★RED個別・北中コースは、名簿に student_id が入ってから足す（TSU_DEPTS と TSU_ROSTER_DEPTS に足す。
//   そのとき成績管理のレイアウト app/(seiseki)/layout.tsx は模試を使える部門だけを通しているので、そこも直す）。

import { ADMIN_CAMPUS } from '../core/staff';

/** 画面を開ける部門。 */
export const TSU_DEPTS = [ADMIN_CAMPUS, '小中等部'];

/** 通知表を集める生徒の部門（名簿の「部門」）。 */
export const TSU_ROSTER_DEPTS = ['小中等部'];

export function canUseTsuchihyo(campus: string): boolean {
  return TSU_DEPTS.includes(campus);
}

/** 見える生徒の部門。管理部門は null（対象の部門ぜんぶ）。 */
export function tsuScope(campus: string): string | null {
  return campus === ADMIN_CAMPUS ? null : campus;
}
