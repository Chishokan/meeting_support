// 問合せ管理「変更の申請」（/inquiry-board/henkou と経理の画面）の API。
//   GET            … 申請と、申請できる申込（申込履歴に台帳の氏名・校舎を付けたもの。連絡先は返さない）
//   GET ?only=changes … 申請だけ（経理の画面。申込は経理の API で読んでいるため、台帳を2回読まない）
//   POST           … 申請する（body.entryId と申請の内容）
//   PUT            … 申請を動かす（body.id・version・action）。edit／withdraw は小中等部と管理部門、
//                    done／return／reopen は管理部門「総務・人事・支援・管理」だけ
// 申込履歴と台帳は、ここからは書き換えない。

import { randomUUID } from 'crypto';
import { getSession } from '@/lib/core/auth';
import { jstDate } from '@/lib/core/companyKnowledge';
import { canUseInquiryBoard } from '@/lib/inquiryBoardAccess';
import { KEIRI_ACTIONS, nextStatus, validateChange, type ApplicationRow, type ChangeAction, type InquiryChange } from '@/lib/inquiry/changes';
import { createChange, getChange, listChanges, updateChange, type ChangePatch, type Fail } from '@/lib/inquiry/changeStore';
import { buildKeiriRows, courseOf } from '@/lib/inquiry/entries';
import { listWithEntries } from '@/lib/inquiry/entryStore';
import { canUseKeiri } from '@/lib/inquiry/keiriAccess';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function gate() {
  const session = getSession();
  if (!session) return { error: Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 }) };
  if (!canUseInquiryBoard(session.campus)) return { error: Response.json({ ok: false, reason: 'forbidden' }, { status: 403 }) };
  return { session };
}

function todayIso(): string {
  const { y, m, d } = jstDate(new Date());
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const STATUS_OF: Record<string, number> = { not_found: 404, conflict: 409, already_open: 409, not_configured: 200 };
const failed = (r: Fail, item?: InquiryChange) => Response.json({ ...r, item }, { status: STATUS_OF[r.reason] ?? 502 });

export async function GET(req: Request) {
  const g = gate();
  if (g.error) return g.error;
  if (new URL(req.url).searchParams.get('only') === 'changes') {
    const c = await listChanges();
    return c.ok ? Response.json({ ok: true, changes: c.items }) : Response.json(c);
  }
  const [c, list] = await Promise.all([listChanges(), listWithEntries()]);
  if (!c.ok) return Response.json(c);
  if (!list.ok) return Response.json({ ok: false, reason: list.reason });
  if (!list.supported) return Response.json({ ok: false, reason: 'entries_not_supported' });
  const applications: ApplicationRow[] = buildKeiriRows(list.items, list.entries).map((r) => ({
    entryId: r.id, inquiryId: r.inquiryId, studentName: r.studentName, kana: r.kana, grade: r.grade, campus: r.campus,
    courseName: r.courseName || r.kind, course: courseOf(r), appliedAt: r.appliedAt, billed: r.keiriStatus === '請求済み',
  }));
  return Response.json({ ok: true, changes: c.items, applications, today: todayIso() });
}

export async function POST(req: Request) {
  const g = gate();
  if (g.error) return g.error;
  const body = await req.json().catch(() => ({}));
  const entryId = String(body?.entryId ?? '').trim();
  if (!entryId) return Response.json({ ok: false, reason: 'bad_id' }, { status: 400 });
  const v = validateChange(body, todayIso());
  if (!v.ok) return Response.json({ ok: false, reason: 'invalid', errors: v.errors }, { status: 400 });
  // 実在する申込にだけ付ける
  const list = await listWithEntries();
  if (!list.ok) return Response.json({ ok: false, reason: list.reason }, { status: 502 });
  const entry = list.entries.find((e) => e.id === entryId);
  if (!entry) return Response.json({ ok: false, reason: 'entry_not_found' }, { status: 404 });
  const r = await createChange({
    ...v.value, id: randomUUID(), entryId, inquiryId: entry.inquiryId, status: '申請中',
    requestedBy: g.session!.name, requestedAt: new Date().toISOString(), keiriComment: '', handledBy: '', handledAt: '', version: 1,
  });
  return r.ok ? Response.json(r) : failed(r);
}

export async function PUT(req: Request) {
  const g = gate();
  if (g.error) return g.error;
  const { name, campus } = g.session!;
  const body = await req.json().catch(() => ({}));
  const id = String(body?.id ?? '').trim();
  const action = String(body?.action ?? '') as ChangeAction;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ ok: false, reason: 'bad_id' }, { status: 400 });
  if (KEIRI_ACTIONS.includes(action) && !canUseKeiri(campus)) return Response.json({ ok: false, reason: 'forbidden' }, { status: 403 });

  const got = await getChange(id);
  if (!got.ok) return failed(got);
  const cur = got.item;
  if (cur.version !== Number(body?.version)) return failed({ ok: false, reason: 'conflict' }, cur);
  const status = nextStatus(cur.status, action);
  if (!status) return Response.json({ ok: false, reason: 'bad_action' }, { status: 400 });

  const now = new Date().toISOString();
  const comment = String(body?.comment ?? '').trim();
  let patch: ChangePatch = { status };
  if (action === 'edit') {
    const v = validateChange(body, todayIso());
    if (!v.ok) return Response.json({ ok: false, reason: 'invalid', errors: v.errors }, { status: 400 });
    // 前回の差し戻しの理由（keiriComment）は、経理が直ったかを見比べられるように残す
    patch = { ...v.value, status, requestedBy: name, requestedAt: now, handledBy: '', handledAt: '' };
  } else if (action === 'return') {
    if (!comment || comment.length > 500) return Response.json({ ok: false, reason: 'need_comment' }, { status: 400 });
    patch = { status, keiriComment: comment, handledBy: name, handledAt: now };
  } else if (action === 'done') {
    patch = { status, handledBy: name, handledAt: now };
  } else if (action === 'reopen') {
    patch = { status, handledBy: '', handledAt: '' };
  }
  const r = await updateChange(cur, patch);
  if (r.ok) return Response.json(r);
  if (r.reason === 'conflict') {
    const latest = await getChange(id);
    return failed(r, latest.ok ? latest.item : undefined);
  }
  return failed(r);
}
