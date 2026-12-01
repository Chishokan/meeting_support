import SukimaApplyUI from '@/components/SukimaApplyUI';
import { devLineMode, liffId } from '@/lib/monpai/lineAuth';

// 採用LINEのリッチメニュー・応答メッセージから開く応募画面（LIFF）。
// LIFF の ID はサーバの環境変数（SUKIMA_LIFF_ID）から渡す。手元の開発で未設定なら、LINE なしで試せる。
export const dynamic = 'force-dynamic';

export default function SukimaPage() {
  return <SukimaApplyUI liffId={liffId()} devMode={devLineMode() && !liffId()} />;
}
