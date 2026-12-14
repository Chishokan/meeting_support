// 月間スケジュール一覧（スプレッドシート）の読み出し。サーバ専用。
// 読み出し口は、スプレッドシートに付けた専用の Apps Script（apps_script/schedule.gs。SCHEDULE_SCRIPT_URL / SCHEDULE_SCRIPT_TOKEN）。
// 読み取り（部門・区分・日付・時刻）は lib/scheduleSheet.ts。
// ダッシュボードを開くたびに読むと遅いので、読んだ結果を5分ためておく（シートを直してから最大5分でカレンダーに出る）。

import { parseSchedule, type SheetEvent } from '@/lib/scheduleSheet';

const CACHE_MS = 5 * 60 * 1000;
let cache: { at: number; events: SheetEvent[]; fetchedAt: string } | null = null;

export type ScheduleResult =
  | { ok: true; events: SheetEvent[]; fetchedAt: string }
  | { ok: false; reason: 'not_configured' | 'not_deployed' | 'invalid_token' | 'upstream_error' | 'timeout' | 'network_error' };

export function scheduleConfigured(): boolean {
  return Boolean(process.env.SCHEDULE_SCRIPT_URL);
}

export async function loadSchedule(opts: { fresh?: boolean } = {}): Promise<ScheduleResult> {
  const url = process.env.SCHEDULE_SCRIPT_URL;
  if (!url) return { ok: false, reason: 'not_configured' };
  if (!opts.fresh && cache && Date.now() - cache.at < CACHE_MS) {
    return { ok: true, events: cache.events, fetchedAt: cache.fetchedAt };
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'listSchedule', token: process.env.SCHEDULE_SCRIPT_TOKEN || '' }),
      cache: 'no-store',
      signal: ctl.signal,
    });
    const j = (await res.json().catch(() => null)) as
      | { ok?: boolean; reason?: string; service?: string; months?: { name: string; values: string[][] }[]; fetchedAt?: string }
      | null;
    if (!res.ok || !j) return { ok: false, reason: 'upstream_error' };
    if (j.reason === 'invalid_token') return { ok: false, reason: 'invalid_token' };
    // 別の Apps Script（会議DXなど）を指している・古いコードのままのときは、印（service）と months が無い
    if (j.ok !== true || j.service !== 'chishokan-schedule' || !Array.isArray(j.months)) return { ok: false, reason: 'not_deployed' };
    const events = parseSchedule(j.months);
    const fetchedAt = String(j.fetchedAt ?? new Date().toISOString());
    cache = { at: Date.now(), events, fetchedAt };
    return { ok: true, events, fetchedAt };
  } catch {
    return { ok: false, reason: ctl.signal.aborted ? 'timeout' : 'network_error' };
  } finally {
    clearTimeout(timer);
  }
}
