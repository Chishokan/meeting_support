// 経理画面の「過去の申込を取り込む」。
//   POST { since:'YYYY-MM-DD', apply?:boolean }
//     台帳の備考にある HP フォームの記録（[12/3 10:08 HPフォーム:冬期講習お申込] …）から、
//     since 以降の申込のうち、まだ申込履歴に無いものを起こす。
//     apply が無ければ件数だけ返す（確認用）。apply:true で申込履歴に書く。何度実行しても二重にならない。
//
// 公開より前に届いた申込は申込履歴に無いので、経理画面を使い始めるときに一度だけ実行する。
// 開けるのは管理部門だけ（経理画面と同じ判定）。氏名などの値は返さない（件数とフォーム名だけ）。

import { randomUUID } from 'crypto';
import { getSession } from '@/lib/core/auth';
import { jstDate } from '@/lib/core/companyKnowledge';
import { nowJp } from '@/lib/inquiryStore';
import { backfillEntries, monthOfEntry } from '@/lib/inquiry/entries';
import { importEntries, listWithEntries } from '@/lib/inquiry/entryStore';
import { canUseKeiri } from '@/lib/inquiry/keiriAccess';

export const runtime = 'nodejs';
export const maxDuration = 60;

function todayIso(): string {
  const { y, m, d } = jstDate(new Date());
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export async function POST(req: Request) {
  const session = getSession();
  if (!session) return Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
  if (!canUseKeiri(session.campus)) return Response.json({ ok: false, reason: 'forbidden' }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const since = String(body?.since ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) return Response.json({ ok: false, reason: 'bad_since' }, { status: 400 });

  const list = await listWithEntries();
  if (!list.ok) return Response.json({ ok: false, reason: list.reason }, { status: 502 });
  if (!list.supported) return Response.json({ ok: false, reason: 'entries_not_supported' }, { status: 409 });

  const fresh = backfillEntries(list.items, list.entries, {
    since, todayIso: todayIso(), ts: nowJp(), user: `${session.name}（取り込み）`, newId: randomUUID,
  });
  // 確認用の内訳（月別・フォーム別の件数）。個人の情報は入れない
  const byMonth: Record<string, number> = {};
  const byForm: Record<string, number> = {};
  for (const e of fresh) {
    const ym = monthOfEntry(e.appliedAt) || '不明';
    byMonth[ym] = (byMonth[ym] ?? 0) + 1;
    const form = e.courseName || `（フォーム名なし：${e.kind}）`;
    byForm[form] = (byForm[form] ?? 0) + 1;
  }

  if (!body?.apply) return Response.json({ ok: true, applied: false, count: fresh.length, byMonth, byForm });

  const r = await importEntries(fresh);
  if (!r.ok) return Response.json({ ok: false, reason: r.reason }, { status: 502 });
  console.log('[INQUIRY_KEIRI_BACKFILL]', JSON.stringify({ since, added: r.added, skipped: r.skipped }));
  return Response.json({ ok: true, applied: true, count: r.added, skipped: r.skipped, byMonth, byForm });
}
