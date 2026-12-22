import { redirect } from 'next/navigation';
import { getSession } from '@/lib/core/auth';
import TeachClient from './TeachClient';

// 人事が採用チャットのショウに答えを教える画面。社員のログインが必要（スタッフ＝講師・アルバイトは開けない）。
// 資料に無くて答えられなかった質問が並ぶので、答えを書いて「教える」。教えた答えは、次の質問から採用サイトの答えに使われる。
// 決まりは lib/recruitChat/growth.ts、受け口は app/api/recruit-chat/lessons。
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'ショウに教える（採用チャット）｜智翔館',
  robots: { index: false, follow: false },
};

export default function RecruitChatTeachPage() {
  const s = getSession();
  if (!s) redirect('/login?next=/recruit-chat/teach');
  if (s.role === 'teacher') redirect('/');
  return <TeachClient name={s.name} />;
}
