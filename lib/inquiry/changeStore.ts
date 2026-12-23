// 問合せ管理「変更の申請」の保存・取得。サーバ専用。表は supabase/migrations/0012_inquiry_changes.sql。
// 決まり（種類・計算・状態）は lib/inquiry/changes.ts。
//
// 本番・dev：Supabase。手元（Supabase の設定が無く、本番ビルドでない）：.data/inquiry-changes.json（git には入れない）。

import { promises as fs } from 'fs';
import path from 'path';
import { supabaseAdmin } from '@/lib/core/supabase';
import { isOpenStatus, type ChangeInput, type ChangeStatus, type InquiryChange } from './changes';

const TABLE = 'inquiry_changes';
export type Fail = { ok: false; reason: string; code?: string; message?: string };
export type ChangeResult = { ok: true; item: InquiryChange } | Fail;

type DbRow = {
  id: string; entry_id: string; inquiry_id: string; kind: string; status: string; offered_on: string; billing: string;
  amount: number | null; calc: InquiryChange['calc']; campus_to: string; reason: string; requested_by: string; requested_at: string;
  keiri_comment: string; handled_by: string; handled_at: string | null; version: number;
};

const fromDb = (r: DbRow): InquiryChange => ({
  id: r.id, entryId: r.entry_id, inquiryId: r.inquiry_id, kind: r.kind as InquiryChange['kind'], status: r.status as ChangeStatus,
  offeredOn: r.offered_on, billing: r.billing, amount: r.amount, calc: r.calc, campusTo: r.campus_to, reason: r.reason,
  requestedBy: r.requested_by, requestedAt: r.requested_at, keiriComment: r.keiri_comment,
  handledBy: r.handled_by, handledAt: r.handled_at ?? '', version: r.version,
});

const toDb = (c: InquiryChange): DbRow => ({
  id: c.id, entry_id: c.entryId, inquiry_id: c.inquiryId, kind: c.kind, status: c.status, offered_on: c.offeredOn, billing: c.billing,
  amount: c.amount, calc: c.calc, campus_to: c.campusTo, reason: c.reason, requested_by: c.requestedBy, requested_at: c.requestedAt,
  keiri_comment: c.keiriComment, handled_by: c.handledBy, handled_at: c.handledAt || null, version: c.version,
});

/** エラーの中身（理由の文章などの値）はログに残さない。 */
function dbFail(where: string, err: { message?: string; code?: string } | null): Fail {
  const code = err?.code ?? '';
  console.log('[inquiry-changes]', where, code);
  if (code === '23505') return { ok: false, reason: 'already_open' };
  return { ok: false, reason: 'db_error', code, message: (err?.message ?? '').slice(0, 200) };
}

const useLocal = () => !supabaseAdmin() && process.env.NODE_ENV !== 'production';
const LOCAL_FILE = path.join(process.cwd(), '.data', 'inquiry-changes.json');
async function readLocal(): Promise<InquiryChange[]> {
  try {
    const j = JSON.parse(await fs.readFile(LOCAL_FILE, 'utf8'));
    return Array.isArray(j) ? j : [];
  } catch { return []; }
}
async function writeLocal(rows: InquiryChange[]) {
  await fs.mkdir(path.dirname(LOCAL_FILE), { recursive: true });
  await fs.writeFile(LOCAL_FILE, JSON.stringify(rows, null, 2), 'utf8');
}
const hasOpen = (rows: InquiryChange[], entryId: string, exceptId = '') =>
  rows.some((r) => r.entryId === entryId && r.id !== exceptId && isOpenStatus(r.status));

/** 申請をすべて、新しい順に。 */
export async function listChanges(): Promise<{ ok: true; items: InquiryChange[] } | Fail> {
  if (useLocal()) return { ok: true, items: (await readLocal()).sort((a, b) => (a.requestedAt < b.requestedAt ? 1 : -1)) };
  const db = supabaseAdmin();
  if (!db) return { ok: false, reason: 'not_configured' };
  const items: InquiryChange[] = [];
  // 1回で返る行数には上限があるので、1000行ずつ読む
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await db.from(TABLE).select('*').order('requested_at', { ascending: false }).order('id').range(from, from + 999);
    if (error) return dbFail('list', error);
    items.push(...((data ?? []) as DbRow[]).map(fromDb));
    if ((data ?? []).length < 1000) break;
  }
  return { ok: true, items };
}

export async function getChange(id: string): Promise<ChangeResult> {
  if (useLocal()) {
    const item = (await readLocal()).find((r) => r.id === id);
    return item ? { ok: true, item } : { ok: false, reason: 'not_found' };
  }
  const db = supabaseAdmin();
  if (!db) return { ok: false, reason: 'not_configured' };
  const { data, error } = await db.from(TABLE).select('*').eq('id', id).maybeSingle();
  if (error) return dbFail('get', error);
  return data ? { ok: true, item: fromDb(data as DbRow) } : { ok: false, reason: 'not_found' };
}

/** 申請を足す。その申込に終わっていない申請があれば already_open（表の一意の索引でも守る）。 */
export async function createChange(item: InquiryChange): Promise<ChangeResult> {
  if (useLocal()) {
    const rows = await readLocal();
    if (hasOpen(rows, item.entryId)) return { ok: false, reason: 'already_open' };
    await writeLocal([...rows, item]);
    return { ok: true, item };
  }
  const db = supabaseAdmin();
  if (!db) return { ok: false, reason: 'not_configured' };
  const { data, error } = await db.from(TABLE).insert(toDb(item)).select('*').single();
  return error ? dbFail('insert', error) : { ok: true, item: fromDb(data as DbRow) };
}

export type ChangePatch = Partial<ChangeInput & Pick<InquiryChange, 'status' | 'requestedBy' | 'requestedAt' | 'keiriComment' | 'handledBy' | 'handledAt'>>;

/** 読んだときの版（cur.version）のままのときだけ書く。先に誰かが変えていたら conflict。 */
export async function updateChange(cur: InquiryChange, patch: ChangePatch): Promise<ChangeResult> {
  const next: InquiryChange = { ...cur, ...patch, version: cur.version + 1 };
  if (useLocal()) {
    const rows = await readLocal();
    const i = rows.findIndex((r) => r.id === cur.id);
    if (i < 0) return { ok: false, reason: 'not_found' };
    if (rows[i].version !== cur.version) return { ok: false, reason: 'conflict' };
    if (isOpenStatus(next.status) && hasOpen(rows, next.entryId, next.id)) return { ok: false, reason: 'already_open' };
    rows[i] = next;
    await writeLocal(rows);
    return { ok: true, item: next };
  }
  const db = supabaseAdmin();
  if (!db) return { ok: false, reason: 'not_configured' };
  const { data, error } = await db.from(TABLE)
    .update({ ...toDb(next), updated_at: new Date().toISOString() })
    .eq('id', cur.id).eq('version', cur.version).select('*').maybeSingle();
  if (error) return dbFail('update', error);
  return data ? { ok: true, item: fromDb(data as DbRow) } : { ok: false, reason: 'conflict' };
}
