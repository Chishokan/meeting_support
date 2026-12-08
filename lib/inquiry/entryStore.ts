// 問合せ管理の「申込履歴」の保存・取得。サーバ専用。
//
// 本番：Apps Script（apps_script/Code.gs の listInquiryRecords（withEntries）/ saveInquiryEntry / importInquiryEntries）
//       経由で、台帳と同じスプレッドシートの「申込履歴」タブを読み書きする。
// 開発：APPS_SCRIPT_URL が無いときは .data/inquiry-entries.json に保存する（git には入れない）。
//
// ★古い Apps Script（申込履歴を知らない版）は、知らない action を会話ログへ書いてしまう。
//   そのため、まず listInquiryRecords に withEntries を付けて呼び、応答に entries があるとき（＝新しい版）だけ
//   saveInquiryEntry / importInquiryEntries を呼ぶ。entries が無ければ supported:false を返し、何も書かない。

import { promises as fs } from 'fs';
import path from 'path';
import type { InquiryRecord } from '../inquiryRecords';
import { callGas, fromSheetRow, listRecords, nowJp } from '../inquiryStore';
import { ENTRY_FIELDS, entryFromSheetRow, entryKey, entryToSheetRow, type InquiryEntry } from './entries';

export type ListWithEntries =
  | { ok: true; items: InquiryRecord[]; entries: InquiryEntry[]; supported: boolean; fetchedAt: string; backend: 'sheet' | 'local' }
  | { ok: false; reason: string };

export type EntrySaveResult =
  | { ok: true; item: InquiryEntry; duplicate?: boolean }
  | { ok: false; reason: string; item?: InquiryEntry; conflicts?: (keyof InquiryEntry)[] };

type GasEntryResult = {
  ok?: boolean; reason?: string; items?: unknown[]; entries?: unknown[]; fetchedAt?: string;
  item?: Record<string, unknown>; conflicts?: string[]; duplicate?: boolean; added?: number; skipped?: number;
};

function useLocal(): boolean {
  return !process.env.APPS_SCRIPT_URL && process.env.NODE_ENV !== 'production';
}

// ---- 開発用ローカル保存 ---------------------------------------------------

const LOCAL_FILE = path.join(process.cwd(), '.data', 'inquiry-entries.json');

async function readLocal(): Promise<InquiryEntry[]> {
  try {
    const j = JSON.parse(await fs.readFile(LOCAL_FILE, 'utf8'));
    return Array.isArray(j) ? (j as InquiryEntry[]) : [];
  } catch {
    return [];
  }
}

async function writeLocal(rows: InquiryEntry[]): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_FILE), { recursive: true });
  await fs.writeFile(LOCAL_FILE, JSON.stringify(rows, null, 2), 'utf8');
}

// ---- 公開 API ------------------------------------------------------------

// Apps Script が申込履歴に対応していると一度わかったら、このサーバのインスタンスが生きているあいだ覚えておく。
// 経理状況の保存のたびに台帳を読み直さずに済む（保存の往復を1回に減らすため）。
// 対応版から古い版へ戻ることは無いので、true になったら戻さない。
let entriesSupportedSeen = false;

/** 申込履歴に対応した Apps Script だと、このインスタンスで確かめ済みか。 */
export function entriesSupportedCached(): boolean {
  return useLocal() || entriesSupportedSeen;
}

/** 台帳と申込履歴を1回の呼び出しで読む。 */
export async function listWithEntries(): Promise<ListWithEntries> {
  if (useLocal()) {
    const r = await listRecords();
    if (!r.ok) return r;
    return { ok: true, items: r.items, entries: await readLocal(), supported: true, fetchedAt: r.fetchedAt, backend: 'local' };
  }
  const j = (await callGas({ action: 'listInquiryRecords', withEntries: true })) as GasEntryResult;
  if (!j.ok || !Array.isArray(j.items)) return { ok: false, reason: j.reason || 'upstream_error' };
  const items = (j.items as Record<string, unknown>[]).map(fromSheetRow).filter((r) => r.id);
  const supported = Array.isArray(j.entries);
  if (supported) entriesSupportedSeen = true;
  const entries = supported ? (j.entries as Record<string, unknown>[]).map(entryFromSheetRow).filter((e) => e.id) : [];
  return { ok: true, items, entries, supported, fetchedAt: String(j.fetchedAt ?? nowJp()), backend: 'sheet' };
}

/** 申込を1件足す。同じ受付ID・同じ人の同じ分の同じフォームが既にあれば足さず、既にある行を返す。 */
export async function createEntry(entry: InquiryEntry): Promise<EntrySaveResult> {
  if (useLocal()) {
    const rows = await readLocal();
    const dup = rows.find((e) => (entry.intakeId && e.intakeId === entry.intakeId) || entryKey(e) === entryKey(entry));
    if (dup) return { ok: true, item: dup, duplicate: true };
    rows.push(entry);
    await writeLocal(rows);
    return { ok: true, item: entry };
  }
  const j = (await callGas({ action: 'saveInquiryEntry', entry: entryToSheetRow(entry) })) as GasEntryResult;
  if (!j.ok || !j.item) return { ok: false, reason: j.reason || 'upstream_error' };
  return { ok: true, item: entryFromSheetRow(j.item), duplicate: !!j.duplicate };
}

/**
 * 申込の一部の項目だけを書く（patch）。expect＝その項目の編集を始めた時点の値。
 * 他の人が同じ項目を別の値に直していたら reason:'conflict'（決まりは台帳の保存と同じ）。
 */
export async function patchEntry(
  id: string, patch: Partial<InquiryEntry>, expect: Partial<InquiryEntry>, user: string,
): Promise<EntrySaveResult> {
  const keys = Object.keys(patch) as (keyof InquiryEntry)[];
  if (useLocal()) {
    const rows = await readLocal();
    const i = rows.findIndex((e) => e.id === id);
    if (i === -1) return { ok: false, reason: 'not_found' };
    const cur = rows[i];
    const conflicts = keys.filter((k) => k in expect && cur[k] !== expect[k] && cur[k] !== patch[k]);
    if (conflicts.length) return { ok: false, reason: 'conflict', item: cur, conflicts };
    if (!keys.length) return { ok: true, item: cur };
    const next = { ...cur, ...patch, updatedAt: nowJp(), updatedBy: user };
    rows[i] = next;
    await writeLocal(rows);
    return { ok: true, item: next };
  }
  const j = (await callGas({
    action: 'saveInquiryEntry',
    entry: { ID: id, 更新者: user },
    patch: entryToSheetRow(patch),
    expect: entryToSheetRow(expect),
  })) as GasEntryResult;
  if (j.reason === 'conflict' && j.item) {
    const conflicts = (j.conflicts ?? [])
      .map((h) => ENTRY_FIELDS.find((f) => f.header === h)?.key)
      .filter((k): k is keyof InquiryEntry => !!k);
    return { ok: false, reason: 'conflict', item: entryFromSheetRow(j.item), conflicts };
  }
  if (!j.ok || !j.item) return { ok: false, reason: j.reason || 'upstream_error' };
  return { ok: true, item: entryFromSheetRow(j.item) };
}

/** 申込をまとめて足す（過去分の取り込み）。既にある申込は足さない。 */
export async function importEntries(entries: InquiryEntry[]): Promise<{ ok: true; added: number; skipped: number } | { ok: false; reason: string }> {
  if (!entries.length) return { ok: true, added: 0, skipped: 0 };
  if (useLocal()) {
    const rows = await readLocal();
    const have = new Set(rows.map(entryKey));
    const fresh = entries.filter((e) => !have.has(entryKey(e)));
    await writeLocal([...rows, ...fresh]);
    return { ok: true, added: fresh.length, skipped: entries.length - fresh.length };
  }
  const j = (await callGas({ action: 'importInquiryEntries', entries: entries.map(entryToSheetRow) })) as GasEntryResult;
  if (!j.ok) return { ok: false, reason: j.reason || 'upstream_error' };
  return { ok: true, added: Number(j.added ?? 0), skipped: Number(j.skipped ?? 0) };
}
