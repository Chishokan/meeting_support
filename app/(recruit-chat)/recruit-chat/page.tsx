import Script from 'next/script';
import { PAGES, pageKeyOf } from '@/lib/recruitChat/guard';

// 採用チャットのお試しページ。採用サイトに載せる前に、ここで窓の見た目と答えを確かめる。
// ログインなしで開ける（採用サイトに載せる窓と同じもの）。?page=toshin などで、どの募集ページとして聞くかを変えられる。
export const dynamic = 'force-dynamic';

export const metadata = {
  title: '採用チャットのお試し｜智翔館',
  robots: { index: false, follow: false },
};

const EMBED = (origin: string, page: string) =>
  `<script src="${origin}/recruit-chat/widget.js" data-page="${page}" defer></script>`;

export default function RecruitChatTryPage({ searchParams }: { searchParams: { page?: string } }) {
  const page = pageKeyOf(searchParams?.page);
  const keys = Object.keys(PAGES) as (keyof typeof PAGES)[];
  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '32px 20px 160px', lineHeight: 1.8, color: '#1f2a33' }}>
      <h1 style={{ fontSize: 22, margin: '0 0 8px' }}>採用チャットのお試し</h1>
      <p style={{ margin: '0 0 20px' }}>
        右下の［AIに質問］を押すと、採用サイトに載せる窓と同じものが開きます。答えの元は
        <code> lib/recruitChat/answerSource.md </code>
        です。
      </p>
      <h2 style={{ fontSize: 16, margin: '24px 0 8px' }}>どのページとして試すか</h2>
      <ul style={{ paddingLeft: 20, margin: 0 }}>
        {keys.map((k) => (
          <li key={k}>
            {/* 窓はページの読み込みで1回だけ作るので、普通のリンクで開き直す */}
            <a href={`/recruit-chat?page=${k}`} style={{ fontWeight: k === page ? 700 : 400 }}>
              {PAGES[k]}
              {k === page ? '（いま）' : ''}
            </a>
          </li>
        ))}
      </ul>
      <h2 style={{ fontSize: 16, margin: '24px 0 8px' }}>採用サイトに載せるときの1行</h2>
      <pre style={{ whiteSpace: 'pre-wrap', background: '#f5f7f9', padding: 12, borderRadius: 8, fontSize: 13 }}>
        {EMBED('https://meeting-support.vercel.app', page === 'site' ? 'toshin' : page)}
      </pre>
      <p style={{ fontSize: 13, color: '#6b7783' }}>
        会話をはじめからやり直すときは、このタブを閉じて開き直してください（会話はタブを閉じるまで残ります）。
      </p>
      <h2 style={{ fontSize: 16, margin: '24px 0 8px' }}>ショウに教える</h2>
      <p style={{ fontSize: 14, margin: 0 }}>
        資料に無くて答えられなかった質問に、人事が答えを教える画面：<a href="/recruit-chat/teach">/recruit-chat/teach</a>（社員のログインが必要）
      </p>
      <Script src="/recruit-chat/widget.js" data-page={page} data-recruit-chat="" strategy="afterInteractive" />
    </main>
  );
}
