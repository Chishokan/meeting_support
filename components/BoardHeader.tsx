'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { canUseKeiri } from '@/lib/inquiry/keiriAccess';

// 問合せ管理（/inquiry-board）専用のヘッダ。会議DXのサイドバーは使わない。
// 画面の切り替え（台帳／AIに聞く）は門配管理などと同じ app-nav の見た目にそろえる。
// 「AIに聞く」は旧・会議DXの「問い合わせQA」。同じ台帳を使い、使える部門も同じなのでここへ移した。
// 「変更の申請」は、HP から届いた申込のキャンセル・回数計算などを小中等部が申請する画面（経理は「経理」の詳細で処理する）。
// 「経理」は管理部門（総務・人事・支援・管理）にだけ出す（lib/inquiry/keiriAccess.ts。ページと API も同じ判定で守っている）。
const NAV: { href: string; label: string; badge?: string; keiri?: boolean }[] = [
  { href: '/inquiry-board', label: '台帳' },
  { href: '/inquiry-board/henkou', label: '変更の申請' },
  { href: '/inquiry-board/qa', label: 'AIに聞く', badge: 'テスト中' },
  { href: '/inquiry-board/keiri', label: '経理', keiri: true },
];

export default function BoardHeader({ name, campus }: { name: string; campus: string }) {
  const pathname = usePathname();
  async function logout() {
    await fetch('/api/logout', { method: 'POST' });
    window.location.href = '/login?next=/inquiry-board';
  }
  return (
    <header className="board-head">
      <div className="board-brand">
        <Link href="/" className="board-back">← メニュー</Link>
        <span className="board-title">智翔館 問合せ管理</span>
        <span className="board-sub">小中等部</span>
        <nav className="app-nav">
          {NAV.filter((n) => !n.keiri || canUseKeiri(campus)).map((n) => (
            <Link key={n.href} href={n.href} className={`app-nav-item ${pathname === n.href ? 'active' : ''}`}>
              {n.label}
              {n.badge && <span className="app-nav-badge">{n.badge}</span>}
            </Link>
          ))}
        </nav>
      </div>
      <div className="board-who">
        <span className="board-user">{campus}／{name} さん</span>
        <button className="board-logout" onClick={logout}>ログアウト</button>
      </div>
    </header>
  );
}
