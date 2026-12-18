'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { useState } from 'react';

// exact: true は、配下のパス（/moshi/report など）を開いているときにアクティブにしない（成績管理の /moshi は成績入力だけ）。
type NavItem = { href: string; label: string; desc?: string; soon?: boolean; hidden?: boolean; depts?: string[]; exact?: boolean };
type NavGroup = { title?: string; items: NavItem[] };

// 左メニュー。app="meeting"（会議DX）と app="seiseki"（成績管理）で中身を切り替える。
// 会議DXの基本は「部門会議」（事前共有 → 録音 → 議事録 → 次回の事前共有）なので、
// ダッシュボードのすぐ下に置く。全体会議で使うものは見出しの下にまとめる。
// 「ご意見・不具合の報告」はヘルプデスク（総合メニューのアプリ・/helpdesk）へ移した。要項QAはなくした（智翔館AIで聞ける）。
// ★hidden: true はメニューに出さないだけで、画面は URL で開ける。戻すときは hidden を外す。
// ★depts を付けた項目は、その部門でログインした人にだけ出す（項目が1つも出ない見出しは見出しごと出さない）。
const MEETING_NAV: NavGroup[] = [
  {
    items: [
      { href: '/dashboard', label: 'ダッシュボード', desc: '今日の会議・直近の議事録' },
      { href: '/dept-minutes', label: '部門会議', desc: '事前共有 → 録音 → 議事録 → 次回へ' },
    ],
  },
  {
    title: '全体会議',
    items: [
      { href: '/numbers', label: '数値報告', desc: '会議前｜月次・講習期の数値を登録' },
      { href: '/chat', label: '会議AI', desc: '会議前｜事前報告・月次報告・講習の結果報告' },
      { href: '/meeting-review', label: '全体会議振り返り', desc: '会議後｜感想・気づき・やると決めたこと' },
      // 事前報告は会議AIの「報告完了」で自動転記するので、メニューからは外す（会議AIの画面から手で転記もできる）。
      { href: '/report', label: '報告の転記', desc: '事前報告を会議ドキュメントへ', hidden: true },
      { href: '/progress', label: '中間報告', desc: '次の会議まで｜決議事項の進捗', hidden: true },
    ],
  },
  {
    title: '小中等部',
    items: [
      { href: '/task-report', label: '重要タスク報告', desc: '毎週｜マイルストーンの進み具合と改善・工夫', depts: ['小中等部'] },
      { href: '/task-coach', label: 'AI壁打ち', desc: '重要タスク評価をもとに行動計画を相談', depts: ['小中等部'] },
      { href: '/task-eval', label: '重要タスク評価', desc: '毎週の評価を PDF でダウンロード', depts: ['小中等部'] },
    ],
  },
];

// 成績管理（総合メニューのカード「成績管理」。app/(seiseki)/layout.tsx）。
// 使える部門はレイアウトで確かめる（lib/moshi/access.ts の MOSHI_DEPTS）ので、ここでは depts を付けない。
const SEISEKI_NAV: NavGroup[] = [
  {
    title: '本番レベル模試（中3）',
    items: [
      { href: '/moshi', label: '成績入力', desc: '大問ごとの得点・名簿・志望校', exact: true },
      { href: '/moshi/report', label: '成績表・順位表', desc: '個人成績表の印刷・順位表・平均点' },
      { href: '/moshi/ticket', label: '受験票', desc: '受験票の印刷（1枚に2人／4人）' },
      { href: '/moshi/interview', label: '面談（個人成績）', desc: '面談で見せる生徒ごとの成績と推移' },
      { href: '/moshi/import', label: '県一斉模試の取り込み', desc: '県一斉模試の成績と名簿（受験番号）を別々に取り込む' },
      { href: '/moshi/settings', label: '模試の設定', desc: '回の追加・配点と分野・受験票の時間割' },
    ],
  },
  {
    title: '特待生選抜テスト（中1・中2）',
    items: [
      { href: '/moshi/junior', label: '成績入力（中1・中2）', desc: '国語・英語・数学の大問ごとの得点（中3とは別の回）', exact: true },
      { href: '/moshi/junior/report', label: '成績表・順位表（中1・中2）', desc: '個人成績表の印刷・順位表・平均点（国英数）' },
      { href: '/moshi/junior/interview', label: '面談（中1・中2）', desc: '面談で見せる生徒ごとの成績と推移（国英数）' },
    ],
  },
  {
    title: '通知表',
    items: [
      { href: '/tsuchihyo', label: '通知表一覧', desc: '9教科の評定・提出状況・前の学期との差', exact: true },
      { href: '/tsuchihyo/import', label: '通知表の取り込み', desc: '生徒・保護者から届いた分の確認と、写真の取り込み' },
    ],
  },
];

export type SidebarApp = 'meeting' | 'seiseki';

const APPS: Record<SidebarApp, { nav: NavGroup[]; title: string; sub: string }> = {
  meeting: { nav: MEETING_NAV, title: '智翔館 会議DX', sub: '会議事前準備アシスタント' },
  seiseki: { nav: SEISEKI_NAV, title: '智翔館 成績管理', sub: '模試の成績入力・成績表・面談' },
};

// 前方一致だけだと、頭が同じ別の画面（/report と /report-xxx など）までアクティブになるので、
// 完全一致か「その配下のパス」だけをアクティブとみなす。
function isActive(pathname: string | null, href: string, exact = false): boolean {
  if (!pathname) return false;
  return pathname === href || (!exact && pathname.startsWith(href + '/'));
}

export default function Sidebar({ name, campus, app = 'meeting' }: { name: string; campus: string; app?: SidebarApp }) {
  const pathname = usePathname();
  const { nav, title, sub } = APPS[app];
  const [open, setOpen] = useState(false);

  async function logout() {
    await fetch('/api/logout', { method: 'POST' });
    window.location.href = '/login';
  }

  // 非表示の画面を URL で開いたときも、スマホの上のバーに画面名を出す。
  const current = nav.flatMap((g) => g.items).find((n) => isActive(pathname, n.href, n.exact));

  const groups = nav
    .map((g) => ({ ...g, items: g.items.filter((n) => !n.hidden && (!n.depts || n.depts.includes(campus))) }))
    .filter((g) => g.items.length > 0);

  return (
    <>
      {/* モバイル用トップバー */}
      <div className="mobilebar">
        <button className="hamburger" onClick={() => setOpen(true)} aria-label="メニュー">☰</button>
        <span className="mobilebar-title">{current?.label ?? title}</span>
        <span className="mobilebar-who">{name}</span>
      </div>

      {open && <div className="sidebar-overlay" onClick={() => setOpen(false)} />}

      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <Link href="/" className="sidebar-back" onClick={() => setOpen(false)}>← メニューへ</Link>
          <div className="brand-title">{title}</div>
          <div className="brand-sub">{sub}</div>
        </div>

        <nav className="sidebar-nav">
          {groups.map((g, gi) => (
            <div key={g.title ?? gi} className="nav-group">
              {g.title && <div className="nav-group-title">{g.title}</div>}
              {g.items.map((n) => {
                const active = isActive(pathname, n.href, n.exact);
                return (
                  <Link
                    key={n.href}
                    href={n.href}
                    className={`nav-item ${active ? 'active' : ''} ${n.soon ? 'soon' : ''}`}
                    onClick={() => setOpen(false)}
                  >
                    <span className="nav-body">
                      <span className="nav-label">
                        {n.label}
                        {n.soon && <span className="nav-badge">準備中</span>}
                      </span>
                      {n.desc && <span className="nav-desc">{n.desc}</span>}
                    </span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="sidebar-user">
            <div className="user-campus">{campus}</div>
            <div className="user-name">{name} さん</div>
          </div>
          <button className="logout-btn" onClick={logout}>ログアウト</button>
          <div className="app-version">v{process.env.NEXT_PUBLIC_APP_VERSION}</div>
        </div>
      </aside>
    </>
  );
}
