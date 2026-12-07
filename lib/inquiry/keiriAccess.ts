// 問合せ管理の経理画面（/inquiry-board/keiri）を開ける部門。
//   管理部門「総務・人事・支援・管理」（人事・管理・経理の担当者）だけ。小中等部には出さない。
//   画面（ヘッダのタブ・ページ）と API の両方がここを読む。
//
// ★部門名は lib/core/staff.ts の ADMIN_CAMPUS と同じ値（テストで一致を確かめている）。
//   ヘッダ（ブラウザ）とテストからも読むので、ここでは import せずに値で持つ。

export const KEIRI_DEPT = '総務・人事・支援・管理';

export function canUseKeiri(campus: string | undefined | null): boolean {
  return (campus ?? '') === KEIRI_DEPT;
}
