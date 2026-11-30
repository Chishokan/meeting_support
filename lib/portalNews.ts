// 総合画面（メニュー）の「新着のお知らせ」。メニューを開いたときに、会議DXの動きがひと目で分かるようにする。
//   議事録   … 部門会議の議事録が保存された・直された（「部門会議議事録」シート）
//   事前共有 … 部門会議の事前共有が上がった・直された（「部門会議事前共有」シート）
//   数値報告 … 月次の数値の入力期限（その月の月末）が近い・過ぎた。自部門に未入力の校舎（グループ）があるときだけ出す
// 集めるのは app/api/news/route.ts、出すのは components/PortalNews.tsx。
//
// ★画面・API・テストのどこからでも読めるよう、ここには import を置かない（型と計算だけ）。
//   ・数値報告の期間の文字列「2026年11月分」は lib/numberReports.ts の monthPeriod と同じ形
//   ・開催日時を短くする shortDate は lib/deptMinutesPreshare.ts と同じ考え方
// ★出す期間・件数・期限の決まりを変えるときは、下の定数だけ直す。

export type NewsKind = 'minutes' | 'preshare' | 'numbers';

export type NewsItem = {
  key: string; // 一覧の key（同じものが2つ出ないように）
  kind: NewsKind;
  at: string; // 並べ替え・日付の表示に使う日時（日本時間 'YYYY-MM-DD HH:mm'）。期限のお知らせは期限の日
  campus: string; // 部門
  text: string;
  note?: string; // 補足（開催日時・未入力の校舎）
  by?: string; // 保存した人・直した人
  href: string; // 押したときに開く画面
  urgent?: boolean; // 期限のお知らせ。いちばん上に出し、色を付ける
};

/** 議事録・事前共有のお知らせを、何日前の分まで出すか。 */
export const NEWS_DAYS = 14;
/** お知らせの最大件数（枠の中はスクロールで見る）。 */
export const NEWS_MAX = 30;
/** 「NEW」を付ける日数（0＝今日だけ、1＝今日と昨日）。 */
export const NEWS_NEW_DAYS = 1;

/** 月次の数値の入力期限の、何日前からお知らせを出すか（期限はその月の月末）。 */
export const NUMBERS_NOTICE_DAYS = 3;
/** 期限を過ぎても未入力の校舎があるとき、何日後まで「過ぎています」と出すか（0 にすると期限の日で消える）。 */
export const NUMBERS_OVERDUE_DAYS = 7;

const pad = (n: number) => String(n).padStart(2, '0');

function jstParts(d: Date): { y: number; m: number; d: number; h: number; mi: number } {
  const t = new Date(d.getTime() + 9 * 3600 * 1000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes() };
}

/** 日本時間の今日（'YYYY-MM-DD'）。サーバ（UTC）でもブラウザでも同じ日になる。 */
export function jstToday(now = new Date()): string {
  const p = jstParts(now);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

/**
 * シートの日時を、日本時間の 'YYYY-MM-DD HH:mm' にする。読めなければ空文字。
 *   ・'2026/11/30 17:06'（Apps Script の書式・セルが日付になったもの）と '2026-11-30T17:06:00'（時差なし）は日本時間とみなす
 *   ・'2026-11-30T08:06:00.000Z' のように時差の付いたもの（議事録の保存日時）は日本時間に直す
 */
export function jstStamp(s: string): string {
  const t = String(s ?? '').trim();
  if (!t) return '';
  if (/T.*([zZ]|[+-]\d{2}:?\d{2})$/.test(t)) {
    const d = new Date(t);
    if (Number.isNaN(d.getTime())) return '';
    const p = jstParts(d);
    return `${p.y}-${pad(p.m)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}`;
  }
  const m = t.match(/^(\d{4})\s*[/\-.年]\s*(\d{1,2})\s*[/\-.月]\s*(\d{1,2})日?(?:[\sT]+(\d{1,2}):(\d{2}))?/);
  if (!m) return '';
  return `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))} ${pad(Number(m[4] ?? 0))}:${m[5] ?? '00'}`;
}

/** 'YYYY-MM-DD' 同士の日数の差（b − a）。 */
export function dayDiff(a: string, b: string): number {
  const toUtc = (s: string) => {
    const [y, m, d] = s.slice(0, 10).split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(b) - toUtc(a)) / 86400000);
}

/** 一覧に出す日付（'11/30'）。 */
export function newsDate(at: string): string {
  const m = at.match(/^\d{4}-(\d{2})-(\d{2})/);
  return m ? `${Number(m[1])}/${Number(m[2])}` : '';
}

/** 「NEW」を付けるか（今日・昨日のもの。期限のお知らせには付けない）。 */
export function isNewItem(item: NewsItem, today: string, days = NEWS_NEW_DAYS): boolean {
  if (item.urgent || !item.at) return false;
  const diff = dayDiff(item.at, today);
  return diff >= 0 && diff <= days;
}

// 開催日時をお知らせ向けに短くする（先頭の年を落とす）。「2026/9/10 18:00〜」→「9/10 18:00〜」
function shortDate(date: string): string {
  return date.trim().replace(/^\d{4}\s*[/\-.年]\s*/, '');
}

// 直したときの日時があればそれを、無ければ最初に保存した日時を使う。
function latestAt(row: { ts: string; editedAt: string }): { at: string; edited: boolean } {
  const edited = jstStamp(row.editedAt);
  if (edited) return { at: edited, edited: true };
  return { at: jstStamp(row.ts), edited: false };
}

// NEWS_DAYS 日より前のもの・日時を読めないものは出さない。
function inWindow(at: string, today: string, days: number): boolean {
  if (!at) return false;
  const diff = dayDiff(at, today);
  return diff >= 0 && diff <= days;
}

export type MinutesNewsRow = {
  id: string;
  ts: string;
  campus: string;
  user: string;
  title: string;
  editedAt: string;
  editedBy: string;
};

/** 議事録のお知らせ（1件の議事録につき1行。直したときは直した日時で出す）。 */
export function minutesNews(rows: MinutesNewsRow[], today: string, days = NEWS_DAYS): NewsItem[] {
  const out: NewsItem[] = [];
  for (const r of rows) {
    const { at, edited } = latestAt(r);
    if (!inWindow(at, today, days)) continue;
    const title = r.title.trim() || '（会議名なし）';
    out.push({
      key: `minutes-${r.id || `${r.ts}-${title}`}`,
      kind: 'minutes',
      at,
      campus: r.campus,
      text: `「${title}」の議事録が${edited ? '更新されました' : '保存されました'}`,
      by: (edited ? r.editedBy : r.user) || r.user,
      href: r.id ? `/dashboard?minutes=${encodeURIComponent(r.id)}` : '/dashboard',
    });
  }
  return out;
}

export type PreshareNewsRow = {
  id: string;
  ts: string;
  campus: string;
  user: string;
  title: string;
  date: string; // 開催日時（自由入力）
  editedAt: string;
  editedBy: string;
};

/** 部門会議の事前共有のお知らせ（1件の事前共有につき1行。直したとき・議題を足したときは、その日時で出す）。 */
export function preshareNews(rows: PreshareNewsRow[], today: string, days = NEWS_DAYS): NewsItem[] {
  const out: NewsItem[] = [];
  for (const r of rows) {
    const { at, edited } = latestAt(r);
    if (!inWindow(at, today, days)) continue;
    const title = r.title.trim() || '（会議名なし）';
    out.push({
      key: `preshare-${r.id || `${r.ts}-${title}`}`,
      kind: 'preshare',
      at,
      campus: r.campus,
      text: `「${title}」の事前共有が${edited ? '更新されました' : '上がりました'}`,
      note: r.date.trim() ? `開催 ${shortDate(r.date)}` : undefined,
      by: (edited ? r.editedBy : r.user) || r.user,
      href: r.id ? `/dashboard?preshare=${encodeURIComponent(r.id)}` : '/dashboard',
    });
  }
  return out;
}

// ---- 数値報告（月次）の入力期限 ----------------------------------------------

export type NumbersDue = {
  period: string; // '2026年11月分'（数値報告の「対象月」と同じ文字列）
  month: number;
  due: string; // 期限の日（その月の月末。'YYYY-MM-DD'）
  daysLeft: number; // 期限まであと何日か（0＝今日が期限、マイナス＝過ぎた日数）
};

function monthEnd(y: number, m: number): string {
  return `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}

/**
 * いまお知らせを出す期限。期限は対象月の月末。
 *   ・月末の NUMBERS_NOTICE_DAYS 日前から月末まで … その月の分（「あと○日」「今日」）
 *   ・翌月の1日から NUMBERS_OVERDUE_DAYS 日目まで … 前の月の分（「過ぎています」）
 * どちらでもない日は null。
 */
export function numbersDue(
  today: string,
  noticeDays = NUMBERS_NOTICE_DAYS,
  overdueDays = NUMBERS_OVERDUE_DAYS,
): NumbersDue | null {
  const [y, m] = today.split('-').map(Number);
  const cur = monthEnd(y, m);
  const left = dayDiff(today, cur);
  if (left <= noticeDays) return { period: `${y}年${m}月分`, month: m, due: cur, daysLeft: left };
  const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1];
  const prev = monthEnd(py, pm);
  const over = dayDiff(prev, today);
  if (over >= 1 && over <= overdueDays) return { period: `${py}年${pm}月分`, month: pm, due: prev, daysLeft: -over };
  return null;
}

/** その部門で、対象月の数値をまだ入れていない校舎（グループ）。並びは required のまま。 */
export function missingCampuses(
  required: string[],
  entries: { period: string; dept: string; campus: string }[],
  dept: string,
  period: string,
): string[] {
  const done = new Set(entries.filter((e) => e.period === period && e.dept === dept).map((e) => e.campus));
  return required.filter((c) => !done.has(c));
}

/** 数値報告の期限のお知らせ。未入力の校舎が無ければ null（入力が済めば消える）。 */
export function numbersNews(due: NumbersDue, dept: string, missing: string[]): NewsItem | null {
  if (missing.length === 0) return null;
  const d = newsDate(due.due);
  const text =
    due.daysLeft < 0
      ? `${due.month}月分の数値報告の入力期限（${d}）を${-due.daysLeft}日過ぎています`
      : due.daysLeft === 0
        ? `${due.month}月分の数値報告の入力期限は今日（${d}）です`
        : `${due.month}月分の数値報告の入力期限は${d}です（あと${due.daysLeft}日）`;
  return {
    key: `numbers-${due.period}-${dept}`,
    kind: 'numbers',
    at: `${due.due} 23:59`,
    campus: dept,
    text,
    note: `未入力：${missing.join('・')}`,
    href: '/numbers',
    urgent: true,
  };
}

/** お知らせを並べる：期限のお知らせ → 新しい順。最大 max 件。 */
export function sortNews(items: NewsItem[], max = NEWS_MAX): NewsItem[] {
  return [...items]
    .sort((a, b) => {
      if (Boolean(a.urgent) !== Boolean(b.urgent)) return a.urgent ? -1 : 1;
      return b.at.localeCompare(a.at);
    })
    .slice(0, max);
}
