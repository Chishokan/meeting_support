import { redirect } from 'next/navigation';
import { getSession } from '@/lib/core/auth';
import InquiryChangesUI from '@/components/InquiryChangesUI';

// 問合せ管理の「変更の申請」。HP から届いた申込の、キャンセル・回数計算・テキスト代などを小中等部が申請し、経理が処理する。
// 開ける部門は問合せ管理のレイアウト（小中等部と管理部門）と同じ。
export const metadata = { title: '智翔館 問合せ管理｜変更の申請' };

export default function InquiryChangesPage({ searchParams }: { searchParams: { inquiry?: string } }) {
  if (!getSession()) redirect('/login?next=/inquiry-board/henkou');
  return <InquiryChangesUI inquiryId={typeof searchParams.inquiry === 'string' ? searchParams.inquiry : ''} />;
}
