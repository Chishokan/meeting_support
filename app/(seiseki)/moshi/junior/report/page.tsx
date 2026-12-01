import { redirect } from 'next/navigation';
import { getSession } from '@/lib/core/auth';
import { canUseMoshi } from '@/lib/moshi/access';
import { NotAllowed } from '@/components/MoshiShared';
import MoshiJuniorReportUI from '@/components/MoshiJuniorReportUI';

export const dynamic = 'force-dynamic';

// 中1・中2の特待生選抜テストの個人成績表（国語・英語・数学と3教科。1人1枚 A4 横）。中3の成績表（/moshi/report）とは別。
// 生徒の氏名・成績を扱うので、使える部門（lib/moshi/access.ts）の職員だけが開ける（レイアウトと API でも確かめる）。
export default function Page() {
  const s = getSession();
  if (!s) redirect('/login');
  if (!canUseMoshi(s.campus)) return <NotAllowed title="特待生選抜テスト（中1・中2）｜成績表" />;
  return <MoshiJuniorReportUI name={s.name} page="report" />;
}
