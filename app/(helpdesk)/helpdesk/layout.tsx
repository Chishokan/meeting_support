import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { getSession } from '@/lib/core/auth';
import AppHeader from '@/components/AppHeader';
import { isEmployeeRole } from '@/lib/roleAccess';

// ヘルプデスク。困ったときに開く画面をまとめたアプリ（操作マニュアル、研修動画・資料、ご意見・不具合の報告）。
// 要項QAは v1.25.0 でなくした（要項についての質問は智翔館AIでできる）。どれも個人情報を含まないので、全部門が利用できる。
// 研修（v1.56.0）は給与アプリ（Color HRM）の「研修動画/資料」から写したもの。受講チェックはまだ。
// スタッフ（講師・アルバイト）には研修タブだけを開いている（lib/roleAccess.ts）。画面の切り替えも研修だけを出す。
// ログインは全アプリ共通。

export const metadata = {
  title: '智翔館 ヘルプデスク',
  description: '操作マニュアル、研修動画・資料、アプリへのご意見・不具合の報告',
};

const NAV = [
  { href: '/helpdesk/manual', label: 'マニュアル' },
  { href: '/helpdesk/training', label: '研修' },
  { href: '/helpdesk/feedback', label: 'ご意見・不具合の報告' },
];
const STAFF_NAV = NAV.filter((n) => n.href === '/helpdesk/training');

export default function HelpdeskLayout({ children }: { children: ReactNode }) {
  const s = getSession();
  if (!s) redirect('/login?next=/helpdesk/manual');
  const nav = isEmployeeRole(s.role) ? NAV : STAFF_NAV;
  return (
    <div className="board-shell">
      <AppHeader title="ヘルプデスク" name={s.name} campus={s.campus} nav={nav} />
      <main className="board-main">{children}</main>
    </div>
  );
}
