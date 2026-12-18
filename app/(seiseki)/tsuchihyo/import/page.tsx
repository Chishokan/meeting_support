import { redirect } from 'next/navigation';
import { getSession } from '@/lib/core/auth';
import { canUseTsuchihyo } from '@/lib/tsuchihyo/access';
import { NotAllowed } from '@/components/MoshiShared';
import TsuchihyoImportUI from '@/components/TsuchihyoImportUI';

export const dynamic = 'force-dynamic';

// 通知表の取り込み（生徒送信の確認・職員の取り込み）。使える部門（lib/tsuchihyo/access.ts）の職員だけが開ける（API でも確かめる）。
export default function Page() {
  const s = getSession();
  if (!s) redirect('/login?next=/tsuchihyo/import');
  if (!canUseTsuchihyo(s.campus)) return <NotAllowed title="通知表｜取り込み" />;
  return <TsuchihyoImportUI name={s.name} />;
}
