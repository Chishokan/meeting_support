import { redirect } from 'next/navigation';
import { getSession } from '@/lib/core/auth';
import { canUseTsuchihyo } from '@/lib/tsuchihyo/access';
import { NotAllowed } from '@/components/MoshiShared';
import TsuchihyoListUI from '@/components/TsuchihyoListUI';

export const dynamic = 'force-dynamic';

// 通知表一覧。生徒の氏名・評定を扱うので、使える部門（lib/tsuchihyo/access.ts）の職員だけが開ける（API でも確かめる）。
export default function Page() {
  const s = getSession();
  if (!s) redirect('/login?next=/tsuchihyo');
  if (!canUseTsuchihyo(s.campus)) return <NotAllowed title="通知表｜一覧" />;
  return <TsuchihyoListUI name={s.name} />;
}
