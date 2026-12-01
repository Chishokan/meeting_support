import type { ReactNode } from 'react';

// スキマバイト（門配）の応募画面。採用LINEの中で開く（LIFF）。智翔館アプリのログインは使わない。

export const metadata = {
  title: 'スキマバイト｜校門前のチラシ配布｜智翔館',
  description: '智翔館のスキマバイト（校門前のチラシ配布）の応募画面。採用LINEから開きます。',
  robots: { index: false, follow: false },
};

export default function SukimaLayout({ children }: { children: ReactNode }) {
  return <div className="skm-shell">{children}</div>;
}
