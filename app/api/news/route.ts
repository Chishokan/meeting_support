import { getSession } from '@/lib/core/auth';
import { ADMIN_CAMPUS } from '@/lib/core/staff';
import { listPreshareRows } from '@/lib/deptMinutesPreshareGas';
import { DISTRICTS } from '@/lib/monpai/model';
import { getMaster, listRecords } from '@/lib/monpai/store';
import { listNumbers } from '@/lib/numbersStore';
import { campusesFor } from '@/lib/numberReports';
import {
  VIDEO_NEWS_DAYS,
  canPostVideo,
  jstToday,
  minutesNews,
  missingCampuses,
  monpaiNews,
  numbersDue,
  numbersNews,
  preshareNews,
  showsMonpaiNews,
  sortNews,
  videoNews,
  type MinutesNewsRow,
  type NewsItem,
} from '@/lib/portalNews';
import { listVideos } from '@/lib/portalVideoStore';
import { isEmployeeRole } from '@/lib/roleAccess';

export const runtime = 'nodejs';
// Apps Script（議事録・事前共有・数値報告）と門配管理・動画の置き場を並べて読む。Apps Script は1回1〜3秒。
export const maxDuration = 30;

// 総合画面（メニュー）の「新着のお知らせ」。決まりは lib/portalNews.ts、画面は components/PortalNews.tsx。
//   ・議事録・事前共有 … 全部門の分（ダッシュボードと同じく、ほかの部門の会議も見られる）
//   ・数値報告の期限 … ログインしている部門の分だけ。未入力の校舎があるときだけ出す
//   ・門配 … 実績の未入力の回・当月の計画が無い地区（MONPAI_NEWS_DEPTS の部門。いまは全部門）
//   ・動画 … 全体会議のダイジェストなど（管理部門が載せる）
// 社員だけに出す。スタッフ（講師・アルバイト）は middleware でも止まる（/api/news はスタッフに開いていない）。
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

// 門配のお知らせ。前の月と当月の記録と、学校マスタ（計画が要る地区）を読む。読めなければ null。
async function loadMonpaiNews(today: string): Promise<NewsItem[] | null> {
  const month = today.slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  try {
    const [master, records] = await Promise.all([getMaster(), listRecords([prev, month])]);
    // 門配管理の保存先が未設定（手元で Supabase も Apps Script も無いとき）は、お知らせを出さないだけにする
    if (!master.ok && master.reason === 'not_configured') return [];
    if (!master.ok || !records.ok) return null;
    // 学校マスタに学校のある地区だけ、地区の決まった並び（DISTRICTS）で
    const withSchools = new Set(master.schools.map((sc) => sc.district));
    const districts = [
      ...DISTRICTS.filter((d) => withSchools.has(d)),
      ...[...withSchools].filter((d) => !(DISTRICTS as readonly string[]).includes(d)),
    ];
    return monpaiNews(records.items, districts, today);
  } catch {
    return null;
  }
}

export async function GET() {
  const session = getSession();
  if (!session) return Response.json({ ok: false, reason: 'unauthorized', items: [] }, { status: 401 });
  if (!isEmployeeRole(session.role)) return Response.json({ ok: false, reason: 'forbidden', items: [] }, { status: 403 });

  const today = jstToday();
  const dept = session.campus;
  const gas = Boolean(process.env.APPS_SCRIPT_URL);
  // 期限のお知らせを出す日で、校舎（グループ）の決まっている部門のときだけ、数値報告を読む。
  const due = gas ? numbersDue(today) : null;
  const required = due ? campusesFor(dept) : [];

  const [minutes, preshare, numbers, monpai, videos] = await Promise.all([
    gas ? listMinutesRows() : Promise.resolve(null),
    gas ? listPreshareRows() : Promise.resolve(null),
    due && required.length > 0 ? listNumbers('monthly', dept) : Promise.resolve(null),
    showsMonpaiNews(dept) ? loadMonpaiNews(today) : Promise.resolve([] as NewsItem[]),
    listVideos(VIDEO_NEWS_DAYS),
  ]);

  const items: NewsItem[] = [];
  const failed: string[] = [];
  if (gas) {
    if (minutes) items.push(...minutesNews(minutes, today));
    else failed.push('minutes');
    if (preshare?.ok) items.push(...preshareNews(preshare.items, today));
    else failed.push('preshare');
  }
  if (due && numbers) {
    if (numbers.ok) {
      const n = numbersNews(due, dept, missingCampuses(required, numbers.items, dept, due.period));
      if (n) items.push(n);
    } else {
      failed.push('numbers');
    }
  }
  if (monpai) items.push(...monpai);
  else failed.push('monpai');
  items.push(...videoNews(videos, today));

  return Response.json(
    { ok: true, today, items: sortNews(items), failed, canPostVideo: canPostVideo(session, ADMIN_CAMPUS) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
