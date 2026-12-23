import PageHelp from '@/components/PageHelp';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/core/auth';
import { ADMIN_CAMPUS } from '@/lib/core/staff';
import { canViewTrainingStatus } from '@/lib/training';
import TrainingStatus from '@/components/TrainingStatus';

// 研修の受講状況（全員の進み具合とリフレクション）。管理部門と、ロールが管理者の人だけ。
// スタッフにも /helpdesk/training の下は開いているので（lib/roleAccess.ts）、ここで止めて研修タブへ戻す。
export default function HelpdeskTrainingStatusPage() {
  const s = getSession();
  if (!s) redirect('/login?next=/helpdesk/training/status');
  if (!canViewTrainingStatus(s, ADMIN_CAMPUS)) redirect('/helpdesk/training');

  return (
    <div className="manuals">
      <div className="page-head">
        <h1>受講状況</h1>
        <PageHelp>研修の進み具合と、提出されたリフレクションです。［リフレクションを見る］で中身を開きます。</PageHelp>
      </div>

      <TrainingStatus />
    </div>
  );
}
