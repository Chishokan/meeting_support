import TsuchihyoSendUI from '@/components/TsuchihyoSendUI';
import { sendState } from '@/lib/tsuchihyo/send';

export const dynamic = 'force-dynamic';

// 通知表の送信ページ（合言葉なしの URL。/t）。TSUCHIHYO_SEND_TOKEN を入れていないときはここを配る。
// 合言葉を入れているときは /t/<合言葉> だけが開き、ここは「この URL は使えません」になる。
export default function Page() {
  const st = sendState('');
  if (st === 'bad_token') return (
    <div className="ts-send"><h1>この URL は使えません</h1><p>校舎から届いた案内の URL を、もう一度開いてください。</p></div>
  );
  if (st === 'closed') return (
    <div className="ts-send"><h1>受付は終わりました</h1><p>通知表は、校舎の先生に直接お渡しください。</p></div>
  );
  return <TsuchihyoSendUI token="" />;
}
