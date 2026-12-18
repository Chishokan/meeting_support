import type { ReactNode } from 'react';

// 生徒・保護者が開く、通知表の送信ページ。ログイン不要（案内の URL の合言葉だけで開く）。職員側のヘッダ・メニューは出さない。
// 検索エンジンに載らないよう noindex を付ける。

export const metadata = {
  title: '通知表の提出｜智翔館',
  description: '通知表の写真の提出',
  robots: { index: false, follow: false },
};

export default function TsuchihyoSendLayout({ children }: { children: ReactNode }) {
  return (
    <div className="exam-shell">
      <header className="exam-head">
        <span className="exam-brand">智翔館</span>
        <span className="exam-title">通知表の提出</span>
      </header>
      <main className="exam-main">{children}</main>
    </div>
  );
}
