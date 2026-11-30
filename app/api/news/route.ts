import { getSession } from '@/lib/core/auth';
import { listPreshareRows } from '@/lib/deptMinutesPreshareGas';
import { listNumbers } from '@/lib/numbersStore';
import { campusesFor } from '@/lib/numberReports';
import {
  jstToday,
  minutesNews,
  missingCampuses,
  numbersDue,
  numbersNews,
  preshareNews,
  sortNews,
  type MinutesNewsRow,
  type NewsItem,
} from '@/lib/portalNews';

export const runtime = 'nodejs';
// Apps Script を最大3回（議事録・事前共有・数値報告）並べて呼ぶ。1回1〜3秒。
export const maxDuration = 30;

// 総合画面（メニュー）の「新着のお知らせ」。決まりは lib/portalNews.ts、画面は components/PortalNews.tsx。
//   ・議事録・事前共有 … 全部門の分（ダッシュボードと同じく、ほかの部門の会議も見られる）
//   ・数値報告の期限 … ログインしている部門の分だけ。未入力の校舎があるときだけ出す。
//     スタッフ（講師・アルバイト）は数値を入れないので出さない
// どれかの読み出しに失敗しても、読めた分は返す（failed に失敗したものを入れる）。

type GasRow = Record<string, unknown>;

const s = (v: unknown) => String(v ?? '');

// 「部門会議議事録」シートの一覧。お知らせに要る列だけにする（本文は画面に送らない）。
async function listMinutesRows(): Promise<MinutesNewsRow[] | null> {
  const url = process.env.APPS_SCRIPT_URL;
  if (!url) return null;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'listDeptMinutes', token: process.env.APPS_SCRIPT_TOKEN || '' }),
      cache: 'no-store',
    });
    const j = await res.json().catch(() => null);
    if (!res.ok || !j || j.ok !== true || !Array.isArray(j.items)) return null;
    return (j.items as GasRow[]).map((r) => ({
      id: s(r.id), ts: s(r.ts), campus: s(r.campus), user: s(r.user), title: s(r.title),
      editedAt: s(r.editedAt), editedBy: s(r.editedBy),
    }));
  } catch {
    return null;
  }
}

export async function GET() {
  const session = getSession();
  if (!session) return Response.json({ ok: false, reason: 'unauthorized', items: [] }, { status: 401 });
  if (!process.env.APPS_SCRIPT_URL) return Response.json({ ok: false, reason: 'not_configured', items: [] });

  const today = jstToday();
  const dept = session.campus;
  // 期限のお知らせを出す日で、校舎（グループ）の決まっている部門のときだけ、数値報告を読む。
  const due = session.role === 'teacher' ? null : numbersDue(today);
  const required = due ? campusesFor(dept) : [];

  const [minutes, preshare, numbers] = await Promise.all([
    listMinutesRows(),
    listPreshareRows(),
    due && required.length > 0 ? listNumbers('monthly', dept) : Promise.resolve(null),
  ]);

  const items: NewsItem[] = [];
  const failed: string[] = [];
  if (minutes) items.push(...minutesNews(minutes, today));
  else failed.push('minutes');
  if (preshare.ok) items.push(...preshareNews(preshare.items, today));
  else failed.push('preshare');
  if (due && numbers) {
    if (numbers.ok) {
      const n = numbersNews(due, dept, missingCampuses(required, numbers.items, dept, due.period));
      if (n) items.push(n);
    } else {
      failed.push('numbers');
    }
  }

  return Response.json(
    { ok: true, today, items: sortNews(items), failed },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
