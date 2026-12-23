import PageHelp from '@/components/PageHelp';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/core/auth';
import TrainingBrowser from '@/components/TrainingBrowser';

// 研修動画・資料（給与アプリ Color HRM の「研修動画/資料」から写したもの）。
// 並べる研修は lib/training.ts、目次・検索は components/TrainingBrowser.tsx。受講チェックはまだ（見るだけ）。
export default function HelpdeskTrainingPage() {
  const s = getSession();
  if (!s) redirect('/login?next=/helpdesk/training');

  return (
    <div className="manuals">
      <div className="page-head">
        <h1>研修</h1>
        <PageHelp>研修の動画と資料です。動画はこの画面で再生できます。資料は［資料を開く］で Google ドキュメントなどが別の画面で開きます。目次か検索で探してください。</PageHelp>
      </div>

      <TrainingBrowser />
    </div>
  );
}
