import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

// 中1・中2の順位表は「成績表・順位表（中1・中2）」（/moshi/junior/report）の［順位表］タブに移った（中3と同じく1つの画面）。
// 前の URL を開いたときは、そちらへ送る。
export default function Page() {
  redirect('/moshi/junior/report');
}
