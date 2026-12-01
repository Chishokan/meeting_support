import { redirect } from 'next/navigation';
import { getSession } from '@/lib/core/auth';
import { canUseMoshi } from '@/lib/moshi/access';
import { NotAllowed } from '@/components/MoshiShared';
import MoshiJuniorInterviewUI from '@/components/MoshiJuniorInterviewUI';

export const dynamic = 'force-dynamic';

// 中1・中2の特待生選抜テストの面談（生徒を1人選んで、面談で見せる画面）。中3の面談（/moshi/interview）とは別。
// 生徒の氏名・成績を扱うので、使える部門（lib/moshi/access.ts）の職員だけが開ける（レイアウトと API でも確かめる）。
export default function Page() {
  const s = getSession();
  if (!s) redirect('/login');
  if (!canUseMoshi(s.campus)) return <NotAllowed title="特待生選抜テスト（中1・中2）｜面談" />;
  return <MoshiJuniorInterviewUI name={s.name} />;
}
