// 門配管理「スキマ応募」：スキマバイト（門配）の応募の確認と、担当への割り当て。
// 応募者の名前・電話などの個人情報を扱うので、学校マスタ・スタッフ名簿と同じ部門（MASTER_EDIT_DEPTS）だけが使える。
//   GET  … { window, records: 今後の門配（担当・締め切りの印つき）, entries: 応募, people: 応募者, staffLoginUrl }
//   POST { action, ... }
//     assign   { entryId } … 担当にする：門配の担当欄に名前を入れ、門配スタッフの名簿（所属「スキマバイト」）に足す
//     unassign { entryId } … 担当を外す：担当欄から名前を消し、応募に戻す（名簿はそのまま）
//     decline  { entryId } … 見送り（担当に入っていれば外す）
//     reopen   { entryId } … 見送り・取消を応募に戻す
//     close / open { recordId } … この門配の募集を締め切る／再開する
import { getSession } from '@/lib/core/auth';
import { SUKIMA_AFFILIATION, canEditMaster, todayJst, validateRecord, type MonpaiRecord } from '@/lib/monpai/model';
import { listRecords, listStaff, saveRecord, saveStaff } from '@/lib/monpai/store';
import { addDays, addToStaff, monthsBetween, normName, removeFromStaff } from '@/lib/monpai/sukima';
import {
  currentWindow, getEntry, listApplications, listClosed, setClosed, setEntryStatus,
} from '@/lib/monpai/sukimaStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** 名簿に入れるときの所属。スタッフ用画面のログインで「スキマバイト」→名前 と選ぶ（この所属はゲスト＝報告だけ） */
const ROSTER_AFFILIATION = SUKIMA_AFFILIATION;

function gate() {
  const s = getSession();
  if (!s) return { err: Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 }) };
  if (!canEditMaster(s.campus)) return { err: Response.json({ ok: false, reason: 'forbidden' }, { status: 403 }) };
  return { s };
}

const fail = (reason: string, status = 502, errors?: string[]) => Response.json({ ok: false, reason, errors }, { status });

export async function GET(req: Request) {
  const g = gate();
  if (g.err) return g.err;
  const today = todayJst();
  const window = currentWindow(today);
  const since = addDays(today, -30);
  const [rec, closed, apps] = await Promise.all([
    listRecords(monthsBetween(since, window.to)),
    listClosed(),
    listApplications(since),
  ]);
  if (!rec.ok) return fail(rec.reason);
  if (!closed.ok) return fail(closed.reason, closed.reason === 'not_supported' ? 400 : 502);
  if (!apps.ok) return fail(apps.reason);
  const withEntries = new Set(apps.entries.map((e) => e.recordId));
  const records = rec.items
    .filter((r) => (r.date >= today && r.date <= window.to) || withEntries.has(r.id))
    .map((r) => ({
      id: r.id, date: r.date, time: r.time, district: r.district, school: r.school, staff1: r.staff1, staff2: r.staff2,
      status: r.status, done: r.done, closed: closed.ids.has(r.id),
      open: r.status === '予定' && r.done == null && r.date >= window.from && r.date <= window.to && !closed.ids.has(r.id),
    }))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const origin = new URL(req.url).origin;
  return Response.json({
    ok: true, today, window, records, entries: apps.entries, people: apps.people,
    staffLoginUrl: `${origin}/monpai-staff/login`,
  });
}

async function findRecord(id: string, date: string): Promise<{ ok: true; record: MonpaiRecord } | { ok: false; reason: string }> {
  const r = await listRecords([date.slice(0, 7)]);
  if (!r.ok) return r;
  const record = r.items.find((x) => x.id === id);
  return record ? { ok: true, record } : { ok: false, reason: 'record_missing' };
}

async function writeStaff(record: MonpaiRecord, next: { staff1: string; staff2: string }, user: string) {
  const v = validateRecord({ ...record, ...next });
  if (!v.ok) return { ok: false as const, reason: 'invalid', errors: v.errors };
  return saveRecord(record.id, v.value, user);
}

export async function POST(req: Request) {
  const g = gate();
  if (g.err) return g.err;
  const user = g.s.name;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(b.action ?? '');

  if (action === 'close' || action === 'open') {
    const recordId = String(b.recordId ?? '').trim();
    if (!recordId) return fail('bad_request', 400);
    const r = await setClosed(recordId, action === 'close', user);
    return r.ok ? Response.json({ ok: true }) : fail(r.reason);
  }

  const entryId = String(b.entryId ?? '').trim();
  if (!entryId) return fail('bad_request', 400);
  const got = await getEntry(entryId);
  if (!got.ok) return fail(got.reason, got.reason === 'not_found' ? 404 : 502);
  const { entry, person } = got;
  if (!person) return fail('person_missing', 404);

  if (action === 'assign') {
    if (entry.status === '取消') return fail('canceled', 409);
    const f = await findRecord(entry.recordId, entry.date);
    if (!f.ok) return fail(f.reason, f.reason === 'record_missing' ? 404 : 502);
    if (f.record.status === '中止') return fail('record_canceled', 409);
    const next = addToStaff(f.record, person.name);
    if (next) {
      const w = await writeStaff(f.record, next, user);
      if (!w.ok) return fail(w.reason, w.reason === 'invalid' ? 400 : 502, 'errors' in w ? w.errors : undefined);
    }
    // 門配スタッフの名簿：同じ名前の人がいなければ、所属「スキマバイト」で足す（スタッフ用画面に入れるように）
    let rosterAdded = false;
    const roster = await listStaff();
    if (roster.ok && !roster.items.some((x) => normName(x.name) === normName(person.name))) {
      const sv = await saveStaff({
        affiliation: ROSTER_AFFILIATION, name: normName(person.name), order: 0, active: true,
        note: [person.affiliation, person.lineName && `LINE：${person.lineName}`].filter(Boolean).join('／').slice(0, 100),
      });
      rosterAdded = sv.ok;
    }
    const st = await setEntryStatus(entry.id, '担当', user);
    if (!st.ok) return fail(st.reason);
    return Response.json({ ok: true, rosterAdded, rosterAffiliation: ROSTER_AFFILIATION, staffChanged: !!next });
  }

  if (action === 'unassign' || action === 'decline') {
    if (entry.status === '担当') {
      const f = await findRecord(entry.recordId, entry.date);
      if (f.ok) {
        const next = removeFromStaff(f.record, person.name);
        if (next) {
          const w = await writeStaff(f.record, next, user);
          if (!w.ok) return fail(w.reason, w.reason === 'invalid' ? 400 : 502, 'errors' in w ? w.errors : undefined);
        }
      } else if (f.reason !== 'record_missing') {
        return fail(f.reason);
      }
    }
    const st = await setEntryStatus(entry.id, action === 'decline' ? '見送り' : '応募', user);
    return st.ok ? Response.json({ ok: true }) : fail(st.reason);
  }

  if (action === 'reopen') {
    const st = await setEntryStatus(entry.id, '応募', user, { onlyFrom: ['見送り', '取消'] });
    return st.ok ? Response.json({ ok: true }) : fail(st.reason, st.reason === 'not_found' ? 409 : 502);
  }

  return fail('bad_action', 400);
}
