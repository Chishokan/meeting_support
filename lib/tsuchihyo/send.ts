// 生徒・保護者の送信ページ（/t/<合言葉>）を開けるかどうか。サーバ専用。
//   TSUCHIHYO_SEND_TOKEN … URL に入れる合言葉（16文字以上の英数字）。未設定なら送信ページは閉じたまま
//   TSUCHIHYO_SEND_UNTIL … 受付の最終日（YYYY-MM-DD。日本時間のその日の終わりまで）。未設定なら期限なし
// ★合言葉は LINE で配る URL に入る。集め終わったら TSUCHIHYO_SEND_TOKEN を消す（か変える）と、古い URL は使えなくなる。

import { timingSafeEqual } from 'crypto';

export type SendState = 'open' | 'closed' | 'bad_token';

export function sendState(token: string, now = new Date()): SendState {
  const want = process.env.TSUCHIHYO_SEND_TOKEN || '';
  if (want.length < 16) return 'closed';
  const a = Buffer.from(String(token));
  const b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return 'bad_token';
  const until = process.env.TSUCHIHYO_SEND_UNTIL || '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(until)) {
    const end = Date.parse(`${until}T23:59:59+09:00`);
    if (Number.isFinite(end) && now.getTime() > end) return 'closed';
  }
  return 'open';
}

// 同じところから続けて送られるのを抑える（サーバのメモリの中だけ。サーバが替わると数え直しになるので、目安）。
const PER_IP = 8;            // 1つの IP から 10分に8件まで
const WINDOW = 10 * 60 * 1000;
const GLOBAL_PER_HOUR = 400; // 全体で1時間に400件まで（AI の呼び出しの上限）
const hits = new Map<string, number[]>();
let globalHits: number[] = [];

export function allowSend(ip: string, now = Date.now()): boolean {
  globalHits = globalHits.filter((t) => now - t < 60 * 60 * 1000);
  if (globalHits.length >= GLOBAL_PER_HOUR) return false;
  const list = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW);
  if (list.length >= PER_IP) { hits.set(ip, list); return false; }
  list.push(now);
  hits.set(ip, list);
  globalHits.push(now);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < WINDOW)) hits.delete(k);
  return true;
}
