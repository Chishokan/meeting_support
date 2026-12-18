// 生徒・保護者の送信ページ（/t）を開けるかどうか。サーバ専用。
//   既定 … 合言葉なしで開く（URL は /t）。URL を知っていれば誰でも送れるので、下の2つで閉じられるようにしてある
//   TSUCHIHYO_SEND_UNTIL … 受付の最終日（YYYY-MM-DD。日本時間のその日の終わりまで）。集め終わる日を入れておく
//   TSUCHIHYO_SEND_OFF   … 1 を入れると、すぐ閉じる（いたずらの送信が続いたとき・集めていない時期）
//   TSUCHIHYO_SEND_TOKEN … 入れると、URL が /t/<その値> だけになる（任意。16文字以上の英数字）。/t は開かなくなる
// ★合言葉なしのあいだの守りは、続けて送れる数の上限（下の allowSend）と、名簿・読み取り結果を返さないこと。

import { timingSafeEqual } from 'crypto';

export type SendState = 'open' | 'closed' | 'bad_token';

export function sendState(token: string, now = new Date()): SendState {
  if ((process.env.TSUCHIHYO_SEND_OFF || '').trim() === '1') return 'closed';
  const want = process.env.TSUCHIHYO_SEND_TOKEN || '';
  if (want) {
    if (want.length < 16) return 'closed';
    const a = Buffer.from(String(token));
    const b = Buffer.from(want);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return 'bad_token';
  }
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
