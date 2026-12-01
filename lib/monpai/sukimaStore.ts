// 門配のスキマバイト募集の保存・取得。サーバ専用。
//
// 保存先は Supabase（supabase/migrations/0009_monpai_sukima.sql）。門配スタッフの名簿と同じく、
// スプレッドシート（Apps Script）の保存先では使えない。手元の開発だけ .data/sukima.json に保存する。
// 門配の記録そのもの（日付・学校・担当）は、これまでどおり lib/monpai/store.ts から読み書きする。

import { promises as fs } from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { jpDateTime, supabaseAdmin } from '../core/supabase';
import { todayJst } from './model';
import { listRecords } from './store';
import {
  SUKIMA_HORIZON_DAYS, SUKIMA_LEAD_DAYS, addDays, monthsBetween, openSlots, slotWindow,
  type ApplyInput, type EntryStatus, type SukimaEntry, type SukimaPerson, type SukimaSlot,
} from './sukima';

type Fail = { ok: false; reason: string };
type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? '' : String(v).trim());

const dbFail = (where: string, err: { message?: string; code?: string } | null): Fail => {
  const code = err?.code ?? '';
  const msg = (err?.message ?? '').replace(/\|/g, '/').slice(0, 200);
  console.log('[sukima-db]', where, code, msg);
  return { ok: false, reason: `db_error|${code}|${msg}` };
};

const intEnv = (k: string, d: number, min: number, max: number) => {
  const n = Number(process.env[k]);
  return Number.isInteger(n) && n >= min && n <= max ? n : d;
};

/** 応募画面に出す期間。SUKIMA_LEAD_DAYS（今日から何日後から。既定1＝明日）・SUKIMA_HORIZON_DAYS（何日後まで。既定35） */
export function currentWindow(today = todayJst()) {
  return slotWindow(today, intEnv('SUKIMA_LEAD_DAYS', SUKIMA_LEAD_DAYS, 0, 14), intEnv('SUKIMA_HORIZON_DAYS', SUKIMA_HORIZON_DAYS, 7, 90));
}

function useLocal(): boolean {
  return !supabaseAdmin() && process.env.NODE_ENV !== 'production';
}

// ---- 手元の開発用 ------------------------------------------------------------

type Local = { people: SukimaPerson[]; entries: SukimaEntry[]; closed: string[] };
const LOCAL_FILE = path.join(process.cwd(), '.data', 'sukima.json');

async function readLocal(): Promise<Local> {
  try {
    const d = JSON.parse(await fs.readFile(LOCAL_FILE, 'utf8')) as Partial<Local>;
    return { people: d.people ?? [], entries: d.entries ?? [], closed: d.closed ?? [] };
  } catch {
    return { people: [], entries: [], closed: [] };
  }
}

async function writeLocal(d: Local): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_FILE), { recursive: true });
  await fs.writeFile(LOCAL_FILE, JSON.stringify(d, null, 2), 'utf8');
}

const nowIso = () => new Date().toISOString();

// ---- 変換 -----------------------------------------------------------------

function fromDbPerson(r: Row): SukimaPerson {
  return {
    lineUserId: s(r.line_user_id), lineName: s(r.line_name), name: s(r.name), kana: s(r.kana),
    affiliation: s(r.affiliation), phone: s(r.phone), note: s(r.note),
    createdAt: jpDateTime(r.created_at as string), updatedAt: jpDateTime(r.updated_at as string),
  };
}

function fromDbEntry(r: Row): SukimaEntry {
  const st = s(r.status) as EntryStatus;
  return {
    id: s(r.id), lineUserId: s(r.line_user_id), recordId: s(r.record_id), date: s(r.date).slice(0, 10),
    time: s(r.time), district: s(r.district), school: s(r.school), message: s(r.message),
    status: (['応募', '担当', '見送り', '取消'] as const).includes(st) ? st : '応募',
    createdAt: jpDateTime(r.created_at as string), updatedAt: jpDateTime(r.updated_at as string), updatedBy: s(r.updated_by),
  };
}

const localTime = (iso: string) => jpDateTime(iso);

// ---- 締め切り ---------------------------------------------------------------

export async function listClosed(): Promise<{ ok: true; ids: Set<string> } | Fail> {
  const db = supabaseAdmin();
  if (db) {
    const { data, error } = await db.from('monpai_sukima_closed').select('record_id');
    if (error) return dbFail('closed', error);
    return { ok: true, ids: new Set((data as Row[]).map((r) => s(r.record_id))) };
  }
  if (!useLocal()) return { ok: false, reason: 'not_supported' };
  return { ok: true, ids: new Set((await readLocal()).closed) };
}

export async function setClosed(recordId: string, closed: boolean, user: string): Promise<{ ok: true } | Fail> {
  const db = supabaseAdmin();
  if (db) {
    const { error } = closed
      ? await db.from('monpai_sukima_closed').upsert({ record_id: recordId, closed_by: user }, { onConflict: 'record_id' })
      : await db.from('monpai_sukima_closed').delete().eq('record_id', recordId);
    return error ? dbFail('setClosed', error) : { ok: true };
  }
  if (!useLocal()) return { ok: false, reason: 'not_supported' };
  const d = await readLocal();
  d.closed = d.closed.filter((x) => x !== recordId);
  if (closed) d.closed.push(recordId);
  await writeLocal(d);
  return { ok: true };
}

// ---- 募集中の門配 -------------------------------------------------------------

/** 応募画面に出す門配（今の期間・締め切りを除く）。 */
export async function getOpenSlots(today = todayJst()): Promise<{ ok: true; slots: SukimaSlot[]; window: { from: string; to: string } } | Fail> {
  const window = currentWindow(today);
  const [rec, closed] = await Promise.all([listRecords(monthsBetween(window.from, window.to)), listClosed()]);
  if (!rec.ok) return rec;
  if (!closed.ok) return closed;
  return { ok: true, slots: openSlots(rec.items, closed.ids, window), window };
}

// ---- 応募者・応募 ------------------------------------------------------------

export async function getPerson(lineUserId: string): Promise<{ ok: true; person: SukimaPerson | null; entries: SukimaEntry[] } | Fail> {
  const db = supabaseAdmin();
  if (db) {
    const [p, e] = await Promise.all([
      db.from('monpai_sukima_people').select('*').eq('line_user_id', lineUserId).maybeSingle(),
      db.from('monpai_sukima_entries').select('*').eq('line_user_id', lineUserId).gte('date', addDays(todayJst(), -60)).order('date'),
    ]);
    if (p.error) return dbFail('person', p.error);
    if (e.error) return dbFail('myEntries', e.error);
    return { ok: true, person: p.data ? fromDbPerson(p.data as Row) : null, entries: (e.data as Row[]).map(fromDbEntry) };
  }
  if (!useLocal()) return { ok: false, reason: 'not_supported' };
  const d = await readLocal();
  const since = addDays(todayJst(), -60);
  return {
    ok: true,
    person: d.people.find((x) => x.lineUserId === lineUserId) ?? null,
    entries: d.entries.filter((x) => x.lineUserId === lineUserId && x.date >= since).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

/**
 * 応募を受け付ける。応募者は上書き（2回目からは前の入力を使い回す）、応募は門配ごとに1行。
 * 同じ門配にすでに応募していればそのまま（取り消した応募は「応募」に戻す）。新しく入った門配の id を返す。
 */
export async function saveApplication(
  who: { lineUserId: string; lineName: string },
  input: ApplyInput,
  slots: SukimaSlot[],
): Promise<{ ok: true; added: string[] } | Fail> {
  const db = supabaseAdmin();
  const person = {
    line_user_id: who.lineUserId, line_name: who.lineName, name: input.name, kana: input.kana,
    affiliation: input.affiliation, phone: input.phone, updated_at: nowIso(),
  };
  if (db) {
    const up = await db.from('monpai_sukima_people').upsert(person, { onConflict: 'line_user_id' });
    if (up.error) return dbFail('savePerson', up.error);
    const ex = await db.from('monpai_sukima_entries').select('id, record_id, status')
      .eq('line_user_id', who.lineUserId).in('record_id', slots.map((x) => x.id));
    if (ex.error) return dbFail('existing', ex.error);
    const have = new Map((ex.data as Row[]).map((r) => [s(r.record_id), r]));
    const fresh = slots.filter((x) => !have.has(x.id));
    const revive = slots.filter((x) => s(have.get(x.id)?.status) === '取消');
    if (fresh.length) {
      const ins = await db.from('monpai_sukima_entries').insert(fresh.map((x) => ({
        line_user_id: who.lineUserId, record_id: x.id, date: x.date, time: x.time, district: x.district, school: x.school,
        message: input.message, status: '応募', updated_by: '応募画面',
      })));
      if (ins.error) return dbFail('insertEntries', ins.error);
    }
    for (const x of revive) {
      const u = await db.from('monpai_sukima_entries').update({
        status: '応募', message: input.message, date: x.date, time: x.time, district: x.district, school: x.school,
        updated_at: nowIso(), updated_by: '応募画面',
      }).eq('id', s(have.get(x.id)?.id));
      if (u.error) return dbFail('reviveEntry', u.error);
    }
    return { ok: true, added: [...fresh, ...revive].map((x) => x.id) };
  }
  if (!useLocal()) return { ok: false, reason: 'not_supported' };
  const d = await readLocal();
  const now = localTime(nowIso());
  const pi = d.people.findIndex((x) => x.lineUserId === who.lineUserId);
  const p: SukimaPerson = {
    lineUserId: who.lineUserId, lineName: who.lineName, name: input.name, kana: input.kana, affiliation: input.affiliation,
    phone: input.phone, note: pi >= 0 ? d.people[pi].note : '', createdAt: pi >= 0 ? d.people[pi].createdAt : now, updatedAt: now,
  };
  if (pi >= 0) d.people[pi] = p; else d.people.push(p);
  const added: string[] = [];
  for (const x of slots) {
    const cur = d.entries.find((e) => e.lineUserId === who.lineUserId && e.recordId === x.id);
    if (cur && cur.status !== '取消') continue;
    const e: SukimaEntry = {
      id: cur?.id ?? randomUUID(), lineUserId: who.lineUserId, recordId: x.id, date: x.date, time: x.time,
      district: x.district, school: x.school, message: input.message, status: '応募',
      createdAt: cur?.createdAt ?? now, updatedAt: now, updatedBy: '応募画面',
    };
    if (cur) Object.assign(cur, e); else d.entries.push(e);
    added.push(x.id);
  }
  await writeLocal(d);
  return { ok: true, added };
}

/** 門配管理の「スキマ応募」：since（YYYY-MM-DD）以降の門配への応募と、その応募者。 */
export async function listApplications(since: string): Promise<{ ok: true; entries: SukimaEntry[]; people: SukimaPerson[] } | Fail> {
  const db = supabaseAdmin();
  if (db) {
    const e = await db.from('monpai_sukima_entries').select('*').gte('date', since).order('date').order('created_at').limit(2000);
    if (e.error) return dbFail('entries', e.error);
    const entries = (e.data as Row[]).map(fromDbEntry);
    const ids = Array.from(new Set(entries.map((x) => x.lineUserId)));
    if (!ids.length) return { ok: true, entries, people: [] };
    const people: SukimaPerson[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const p = await db.from('monpai_sukima_people').select('*').in('line_user_id', ids.slice(i, i + 200));
      if (p.error) return dbFail('people', p.error);
      people.push(...(p.data as Row[]).map(fromDbPerson));
    }
    return { ok: true, entries, people };
  }
  if (!useLocal()) return { ok: false, reason: 'not_supported' };
  const d = await readLocal();
  const entries = d.entries.filter((x) => x.date >= since).sort((a, b) => a.date.localeCompare(b.date));
  return { ok: true, entries, people: d.people.filter((p) => entries.some((x) => x.lineUserId === p.lineUserId)) };
}

export async function getEntry(id: string): Promise<{ ok: true; entry: SukimaEntry; person: SukimaPerson | null } | Fail> {
  const db = supabaseAdmin();
  if (db) {
    const e = await db.from('monpai_sukima_entries').select('*').eq('id', id).maybeSingle();
    if (e.error) return dbFail('entry', e.error);
    if (!e.data) return { ok: false, reason: 'not_found' };
    const entry = fromDbEntry(e.data as Row);
    const p = await db.from('monpai_sukima_people').select('*').eq('line_user_id', entry.lineUserId).maybeSingle();
    if (p.error) return dbFail('entryPerson', p.error);
    return { ok: true, entry, person: p.data ? fromDbPerson(p.data as Row) : null };
  }
  if (!useLocal()) return { ok: false, reason: 'not_supported' };
  const d = await readLocal();
  const entry = d.entries.find((x) => x.id === id);
  if (!entry) return { ok: false, reason: 'not_found' };
  return { ok: true, entry, person: d.people.find((p) => p.lineUserId === entry.lineUserId) ?? null };
}

/** 応募の状態を変える。onlyFrom を渡すと、今の状態がそのどれかのときだけ変える（応募者の取り消しなど）。 */
export async function setEntryStatus(
  id: string, status: EntryStatus, user: string, opts: { lineUserId?: string; onlyFrom?: EntryStatus[] } = {},
): Promise<{ ok: true } | Fail> {
  const db = supabaseAdmin();
  if (db) {
    let q = db.from('monpai_sukima_entries').update({ status, updated_at: nowIso(), updated_by: user }).eq('id', id);
    if (opts.lineUserId) q = q.eq('line_user_id', opts.lineUserId);
    if (opts.onlyFrom) q = q.in('status', opts.onlyFrom);
    const { data, error } = await q.select('id');
    if (error) return dbFail('setStatus', error);
    return data && data.length ? { ok: true } : { ok: false, reason: 'not_found' };
  }
  if (!useLocal()) return { ok: false, reason: 'not_supported' };
  const d = await readLocal();
  const e = d.entries.find((x) => x.id === id && (!opts.lineUserId || x.lineUserId === opts.lineUserId));
  if (!e || (opts.onlyFrom && !opts.onlyFrom.includes(e.status))) return { ok: false, reason: 'not_found' };
  e.status = status;
  e.updatedAt = localTime(nowIso());
  e.updatedBy = user;
  await writeLocal(d);
  return { ok: true };
}

/** 保存期間切れの削除：門配の日付から365日たった応募と、応募が1つも残っていない応募者。 */
export async function purgeSukima(today = todayJst()): Promise<{ ok: true; entries: number; people: number } | Fail> {
  const before = addDays(today, -365);
  const db = supabaseAdmin();
  if (db) {
    const e = await db.from('monpai_sukima_entries').delete().lt('date', before).select('id');
    if (e.error) return dbFail('purgeEntries', e.error);
    const left = await db.from('monpai_sukima_entries').select('line_user_id').limit(10000);
    if (left.error) return dbFail('purgeLeft', left.error);
    const keep = new Set((left.data as Row[]).map((r) => s(r.line_user_id)));
    const all = await db.from('monpai_sukima_people').select('line_user_id').lt('updated_at', `${before}T00:00:00+09:00`);
    if (all.error) return dbFail('purgePeople', all.error);
    const gone = (all.data as Row[]).map((r) => s(r.line_user_id)).filter((x) => !keep.has(x));
    for (let i = 0; i < gone.length; i += 200) {
      const p = await db.from('monpai_sukima_people').delete().in('line_user_id', gone.slice(i, i + 200));
      if (p.error) return dbFail('purgePeopleDelete', p.error);
    }
    return { ok: true, entries: (e.data as Row[]).length, people: gone.length };
  }
  if (!useLocal()) return { ok: false, reason: 'not_supported' };
  const d = await readLocal();
  const n = d.entries.length;
  d.entries = d.entries.filter((x) => x.date >= before);
  const m = d.people.length;
  d.people = d.people.filter((p) => d.entries.some((x) => x.lineUserId === p.lineUserId));
  await writeLocal(d);
  return { ok: true, entries: n - d.entries.length, people: m - d.people.length };
}
