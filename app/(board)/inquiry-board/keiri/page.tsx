import { redirect } from 'next/navigation';
import { getSession } from '@/lib/core/auth';
import { canUseKeiri } from '@/lib/inquiry/keiriAccess';
import InquiryKeiriUI from '@/components/InquiryKeiriUI';

// 問合せ管理の「経理」。HP の申込フォームから来た申込を一覧にし、grow へ入力したかを経理状況で持つ（CRM の請求管理の置き換え）。
// 開けるのは管理部門「総務・人事・支援・管理」だけ。問合せ管理のレイアウト（小中等部と管理部門）の内側で、さらに絞る。
export const metadata = { title: '智翔館 問合せ管理｜経理' };

export default function InquiryBoardKeiriPage() {
  const s = getSession();
  if (!s) redirect('/login?next=/inquiry-board/keiri');
  if (!canUseKeiri(s.campus)) {
    return (
      <div className="soon-block">
        <div className="soon-badge">閲覧できません</div>
        <p>経理の画面は管理部門（総務・人事・支援・管理）のみ利用できます。</p>
        <p className="soon-hint">兼務の方は、ログインし直して部門を「総務・人事・支援・管理」にしてください。</p>
      </div>
    );
  }
  return <InquiryKeiriUI name={s.name} />;
}
