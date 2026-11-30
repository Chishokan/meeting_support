import MonpaiSukimaUI from '@/components/MonpaiSukimaUI';
import { getSession } from '@/lib/core/auth';
import { canEditMaster } from '@/lib/monpai/model';
import { liffId } from '@/lib/monpai/lineAuth';

// 門配管理「スキマ応募」。応募者の個人情報を扱うので、管理部門（人事）だけが使う。
export const dynamic = 'force-dynamic';

export default function MonpaiSukimaPage() {
  const id = liffId();
  return <MonpaiSukimaUI canEdit={canEditMaster(getSession()?.campus ?? '')} liffUrl={id ? `https://liff.line.me/${id}` : ''} />;
}
