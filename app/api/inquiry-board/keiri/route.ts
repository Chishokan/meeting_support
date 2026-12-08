// 問合せ管理の経理画面（/inquiry-board/keiri）の API。
//   GET … 申込履歴（請求が出る種別だけ）に台帳の生徒・保護者の項目を付けて返す。追客の項目は返さない
//   PUT … 経理状況・経理メモ・決済方法・支払日だけを書く（body.id＝申込のID、body.base＝編集を始めた時点の4項目）。
//         grow入力日・入力者はサーバが入れる。台帳の項目（氏名・連絡先）と申込の内容はここからは書けない
//
// 開けるのは管理部門「総務・人事・支援・管理」だけ（lib/inquiry/keiriAccess.ts。画面と同じ判定）。
// 住所・メールアドレスなどの値はログに残さない。

import { getSession } from '@/lib/core/auth';
import { jstDate } from '@/lib/core/companyKnowledge';
import { buildKeiriRows, keiriBaseFrom, keiriPatch, validateKeiriEdit, KEIRI_STATUSES, type KeiriEdit } from '@/lib/inquiry/entries';
import { listWithEntries, patchEntry } from '@/lib/inquiry/entryStore';
import { canUseKeiri } from '@/lib/inquiry/keiriAccess';

export const runtime = 'nodejs';
export const maxDuration = 30;

function gate() {
  const session = getSession();
  if (!session) return { error: Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 }) };
  if (!canUseKeiri(session.campus)) {
    return { error: Response.json({ ok: false, reason: 'forbidden' }, { status: 403 }) };
  }
  return { session };
}

function todayIso(): string {
  const { y, m, d } = jstDate(new Date());
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export async function GET() {
  const g = gate();
  if (g.error) return g.error;
  const r = await listWithEntries();
  if (!r.ok) return Response.json({ ok: false, reason: r.reason, rows: [] });
  // Apps Script が申込履歴に対応していない（再デプロイ前）ときは、画面に案内を出す
  if (!r.supported) return Response.json({ ok: false, reason: 'entries_not_supported', rows: [] });
  return Response.json({ ok: true, rows: buildKeiriRows(r.items, r.entries), fetchedAt: r.fetchedAt, backend: r.backend, today: todayIso() });
}

export async function PUT(req: Request) {
  const g = gate();
  if (g.error) return g.error;
  const body = await req.json().catch(() => ({}));
  const id = String(body?.id ?? '').trim();
  if (!id) return Response.json({ ok: false, reason: 'bad_id' }, { status: 400 });
  const v = validateKeiriEdit(body);
  if (!v.ok) return Response.json({ ok: false, reason: 'invalid', errors: v.errors }, { status: 400 });

  // いまの行を読む（対応していない Apps Script へ保存を送らないため・申込が実在するかを確かめるため）
  const list = await listWithEntries();
  if (!list.ok) return Response.json({ ok: false, reason: list.reason }, { status: 502 });
  if (!list.supported) return Response.json({ ok: false, reason: 'entries_not_supported' }, { status: 409 });
  const cur = list.entries.find((e) => e.id === id);
  if (!cur) return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });

  const curEdit: KeiriEdit = {
    keiriStatus: (KEIRI_STATUSES as readonly string[]).includes(cur.keiriStatus) ? cur.keiriStatus : '未請求',
    keiriMemo: cur.keiriMemo, payMethod: cur.payMethod, paidDate: cur.paidDate,
  };
  // base＝画面で編集を始めた時点の値。無ければいまの値を base にする（変えた項目だけを書く）
  const base = keiriBaseFrom(body?.base) ?? curEdit;
  const { patch, expect } = keiriPatch(base, v.value, g.session!.name, todayIso());
  // 空欄だった経理状況（未請求として表示）を「未請求」と比べて衝突にしない
  if ('keiriStatus' in expect && expect.keiriStatus === '未請求' && !cur.keiriStatus) expect.keiriStatus = '';

  const r = await patchEntry(id, patch, expect, g.session!.name);
  if (!r.ok) {
    if (r.reason === 'conflict') {
      return Response.json({ ok: false, reason: 'conflict', conflicts: r.conflicts ?? [] }, { status: 409 });
    }
    const status = r.reason === 'not_found' ? 404 : r.reason === 'not_configured' ? 200 : 502;
    return Response.json({ ok: false, reason: r.reason }, { status });
  }
  const row = buildKeiriRows(list.items, [r.item])[0] ?? null;
  return Response.json({ ok: true, row });
}
