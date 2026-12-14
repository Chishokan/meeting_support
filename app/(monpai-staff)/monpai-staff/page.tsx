import { redirect } from 'next/navigation';
import MonpaiStaffUI from '@/components/MonpaiStaffUI';
import { currentStaff } from '@/lib/monpai/staffSession';

export default async function MonpaiStaffPage() {
  const me = await currentStaff();
  if (!me) redirect('/monpai-staff/login');
  // スキマバイト（ゲスト）は「報告」だけ。月間の計画のタブを出さない（API 側でも読める月を絞る）
  return <MonpaiStaffUI name={me.name} affiliation={me.affiliation} guest={me.guest} />;
}
