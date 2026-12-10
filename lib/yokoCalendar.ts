// ダッシュボードのカレンダーの計算（画面は components/ScheduleCalendar.tsx・YokoMonth.tsx）。
// 月のカレンダーに、要項の講座（料金つき）と、月間スケジュール一覧（lib/scheduleSheet.ts）の予定を重ねて出す。
// 予定リストの表示は、使い比べたうえでやめた（2026-12-10 職員の指示。カレンダーだけを残す）。
//
// ★画面・API・テストのどこからでも読めるよう、ここには import を置かない（型と計算だけ）。
//   要項の読み取り（lib/yokoCards.ts）は、講座の日程の期間を scheduleSpans で作る。

/** 期間（両端を含む。'YYYY-MM-DD'）。 */
export type Span = { start: string; end: string };

/** 次の月へ進められる上限（今月を含めて何か月分）。 */
export const MAX_MONTHS = 6;

const pad = (n: number) => String(n).padStart(2, '0');
const DOW = ['日', '月', '火', '水', '木', '金', '土'];

function ymd(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
}

function toUtc(s: string): number {
  return Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
}

/** 日付に日数を足す。 */
export function addDays(s: string, n: number): string {
  const d = new Date(toUtc(s) + n * 86400000);
  return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** 'YYYY-MM-DD' 同士の日数の差（b − a）。 */
export function dayDiff(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / 86400000);
}

/** 曜日（0＝日曜）。 */
export function dowOf(s: string): number {
  return new Date(toUtc(s)).getUTCDay();
}

/** 日付の見出し（'12/2' と '水'）。 */
export function dayLabel(s: string): { md: string; dow: string; dowIndex: number } {
  const i = dowOf(s);
  return { md: `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`, dow: DOW[i], dowIndex: i };
}

/** '12/2（水）'。 */
export function mdw(s: string): string {
  const l = dayLabel(s);
  return `${l.md}（${l.dow}）`;
}

/** その日を含む週の月曜日。 */
export function weekStartOf(s: string): string {
  return addDays(s, -((dowOf(s) + 6) % 7));
}

// ---- 日程から期間を取る -------------------------------------------------------

const DATE_RE = /(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/g;
// 2つの日付のあいだにこれがあれば「〜までの期間」。無ければ別々の日（「12月6日・12月13日」）。
const RANGE_RE = /[〜～~]|から|[‐－–—―]/;

/**
 * 「日程：」の行から、講座の期間を取る。
 *   「9月12日（土）〜10月17日（土）」→ 9/12〜10/17 の1本
 *   「12月6日（土）・12月13日（土）」→ 12/6 と 12/13 の2本（あいだの日は入れない）
 *   「12月26日〜12月28日、1月4日〜1月6日」→ 2本
 * 年の扱いは lib/yokoCards.ts の datesInSchedule と同じ（行の先頭の年を引き継ぎ、12月→1月だけ繰り上げる）。
 * 重なる・続いている期間は1本にまとめる。
 */
export function scheduleSpans(text: string, fallbackYear?: number): Span[] {
  const lines = text.split('\n').filter((l) => /^[-*・\s]*日程[：:]/.test(l.trim()));
  const spans: Span[] = [];

  for (const line of lines) {
    let year = fallbackYear ?? null;
    let prevMonth: number | null = null;
    let cur: Span | null = null;
    let prevEnd = -1;
    DATE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = DATE_RE.exec(line)) !== null) {
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (m[1]) {
        year = Number(m[1]);
      } else if (year != null && prevMonth != null && mo < prevMonth && prevMonth >= 11) {
        year += 1; // 12月→1月の年またぎだけ繰り上げる
      }
      prevMonth = mo;
      if (year == null || mo < 1 || mo > 12 || d < 1 || d > 31) continue;
      const day = ymd(year, mo, d);
      const between = prevEnd >= 0 ? line.slice(prevEnd, m.index) : '';
      if (cur && RANGE_RE.test(between) && day >= cur.end) {
        cur.end = day; // 「〜」でつながっている
      } else {
        if (cur) spans.push(cur);
        cur = { start: day, end: day };
      }
      prevEnd = m.index + m[0].length;
    }
    if (cur) spans.push(cur);
  }
  return mergeSpans(spans);
}

/** 重なる・続いている期間を1本にまとめ、早い順に並べる。 */
export function mergeSpans(spans: Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const out: Span[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start <= addDays(last.end, 1)) {
      if (s.end > last.end) last.end = s.end;
    } else {
      out.push({ ...s });
    }
  }
  return out;
}

/** 講座の見出しの下の「- 時間：…」のような1行の中身（無ければ空）。 */
export function fieldLine(text: string, label: string): string {
  const re = new RegExp(`^[-*・\\s]*${label}[：:]\\s*(.*)$`);
  for (const l of text.split('\n')) {
    const m = re.exec(l.trim());
    if (m) return m[1].replace(/\s+/g, ' ').trim();
  }
  return '';
}

// ---- 時間 -----------------------------------------------------------------

const TIME_RE = /(\d{1,2})[:：](\d{2})\s*(?:[〜～~\-－–]\s*(?:(\d{1,2})[:：](\d{2}))?)?/;
const WEEKDAY_PAREN = /[（(][月火水木金土日祝・\s成人の振替休]+[）)]/g;

function fmtTime(m: RegExpExecArray): string {
  const start = `${Number(m[1])}:${m[2]}`;
  if (m[3]) return `${start}〜${Number(m[3])}:${m[4]}`;
  return /[〜～~\-－–]/.test(m[0]) ? `${start}〜` : start;
}

/**
 * 講座の「時間：」を、日ごとの時間に分ける。
 *   「9:45〜15:30」→ どの日も 9:45〜15:30
 *   「来校・オンラインとも9:00〜11:50（1月8日（金）の⑨は17:30～19:40予定）」→ ふだん 9:00〜11:50、1/8 は 17:30〜19:40
 *   「12月30日は9:00〜15:20／1月3日は9:00〜11:50」→ 日ごとに
 *   「校舎によって実施時間が異なります…」→ 時間なし（画面では要項の書き方をそのまま出す）
 * 日付の年は、講座の期間（spans）の中にある年を使う。
 */
export function parseTimes(raw: string, spans: Span[]): { def: string; byDate: Record<string, string> } {
  const byDate: Record<string, string> = {};
  let def = '';
  const years = [...new Set(spans.flatMap((s) => [Number(s.start.slice(0, 4)), Number(s.end.slice(0, 4))]))];
  const yearFor = (mo: number, d: number, written: string | undefined): number | null => {
    if (written) return Number(written);
    for (const y of years) {
      const day = ymd(y, mo, d);
      if (spans.some((s) => s.start <= day && day <= s.end)) return y;
    }
    return years[0] ?? null;
  };

  const text = raw
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)) // 全角の数字
    .replace(WEEKDAY_PAREN, '');
  for (const clause of text.split(/[／/、，,；;（）()]/)) {
    const t = TIME_RE.exec(clause);
    if (!t) continue;
    const time = fmtTime(t);
    const re = new RegExp(DATE_RE.source, 'g');
    let m: RegExpExecArray | null;
    let dated = false;
    while ((m = re.exec(clause)) !== null) {
      const y = yearFor(Number(m[2]), Number(m[3]), m[1]);
      if (y == null) continue;
      byDate[ymd(y, Number(m[2]), Number(m[3]))] = time;
      dated = true;
    }
    if (!dated && !def) def = time;
  }
  return { def, byDate };
}

/** その日の時間（日ごとの指定 → ふだんの時間）。分からなければ空。 */
export function timeOn(raw: string, spans: Span[], date: string): string {
  if (!raw) return '';
  const t = parseTimes(raw, spans);
  return t.byDate[date] ?? t.def;
}

/** 並べ替え用：時間の始まり（分）。時間が無いものは後ろ。 */
export function startMinutes(time: string): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 24 * 60;
}

// ---- 要項カードから、日ごとの講座を取る ------------------------------------------

export type CalFee = { audience: string; text: string };

/** 要項カード（app/api/yoko-qa の cards）のうち、カレンダー・予定リストに使うところ。 */
export type CalCardInput = {
  file: string;
  title: string;
  grades: string;
  period: string;
  dept?: string;
  startYmd?: string | null;
  endYmd?: string | null;
  items: {
    name: string;
    when: string;
    startYmd: string | null;
    fees: CalFee[];
    spans?: Span[];
    time?: string; // 「時間：」の書き方そのまま
    place?: string; // 「会場：」
    content?: string; // 「内容：」
  }[];
  wholeFees: CalFee[];
};

type Item<C extends CalCardInput> = C['items'][number];

/** 講座の期間。spans が無い（古い API）ときは開始日の1日だけにする。 */
function itemSpans(it: CalCardInput['items'][number]): Span[] {
  if (it.spans && it.spans.length > 0) return it.spans;
  return it.startYmd ? [{ start: it.startYmd, end: it.startYmd }] : [];
}

/** 講座の内訳が読めなかった要項は、要項全体の期間を1つの講座として扱う。 */
function itemsOf<C extends CalCardInput>(card: C): Item<C>[] {
  if (card.items.length > 0) return card.items as Item<C>[];
  if (card.startYmd && card.endYmd) {
    return [{ name: card.title, when: card.period, startYmd: card.startYmd, fees: [], spans: [{ start: card.startYmd, end: card.endYmd }] } as Item<C>];
  }
  return [];
}

export type DayEvent<C extends CalCardInput = CalCardInput> = {
  card: C;
  item: Item<C>;
  time: string; // その日の時間（分からなければ空）
};

/** その日に実施する講座（時間の早い順。時間の無いものは後ろ）。 */
export function eventsOn<C extends CalCardInput>(cards: C[], date: string): DayEvent<C>[] {
  const out: DayEvent<C>[] = [];
  for (const card of cards) {
    for (const item of itemsOf(card)) {
      const spans = itemSpans(item);
      if (!spans.some((s) => s.start <= date && date <= s.end)) continue;
      out.push({ card, item, time: timeOn(item.time ?? '', spans, date) });
    }
  }
  return out.sort((a, b) => startMinutes(a.time) - startMinutes(b.time));
}

/** from 以降で、講座のある最初の日（days 日先まで探す。無ければ null）。 */
export function firstEventDay(cards: CalCardInput[], from: string, days = 62): string | null {
  for (let i = 0; i <= days; i++) {
    const d = addDays(from, i);
    if (eventsOn(cards, d).length > 0) return d;
  }
  return null;
}

// ---- 月のカレンダー ------------------------------------------------------------

/** 'YYYY-MM'。 */
export function monthOf(s: string): string {
  return s.slice(0, 7);
}

export function addMonths(month: string, n: number): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7)) - 1 + n;
  return `${y + Math.floor(m / 12)}-${pad(((m % 12) + 12) % 12 + 1)}`;
}

/** '2026年12月'。 */
export function monthLabel(month: string): string {
  return `${Number(month.slice(0, 4))}年${Number(month.slice(5, 7))}月`;
}

/** 月のカレンダーの日付（月曜はじまり。前後の月の日も入れて、1週7日ずつ）。 */
export function monthWeeks(month: string): string[][] {
  const first = `${month}-01`;
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const weeks: string[][] = [];
  for (let d = weekStartOf(first); d <= last; d = addDays(d, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)));
  }
  return weeks;
}

/** 前の月へ戻れる上限（今月から何か月前まで）。 */
export const MAX_MONTHS_BACK = 6;

/**
 * 進められる月の範囲：要項の講座とスケジュール表の予定のある月（extraDays＝スケジュール表の予定の日付）。
 * 今月は必ず入れる。前は MAX_MONTHS_BACK か月前まで、先は今月を含めて MAX_MONTHS か月まで。
 */
export function monthRange(
  cards: CalCardInput[],
  today: string,
  extraDays: string[] = [],
  cap = MAX_MONTHS,
): { first: string; last: string } {
  const now = monthOf(today);
  let firstDay = today;
  let lastDay = today;
  for (const c of cards) for (const it of itemsOf(c)) for (const s of itemSpans(it)) if (s.end > lastDay) lastDay = s.end;
  for (const d of extraDays) {
    if (d < firstDay) firstDay = d;
    if (d > lastDay) lastDay = d;
  }
  let first = monthOf(firstDay);
  let last = monthOf(lastDay);
  const minFirst = addMonths(now, -MAX_MONTHS_BACK);
  const maxLast = addMonths(now, cap - 1);
  if (first < minFirst) first = minFirst;
  if (last > maxLast) last = maxLast;
  return { first, last };
}

/** 要項の講座を、スケジュール表の「区分」に当てる（カレンダーの「内容」の絞り込みに使う）。模試・テストのほかは講習。 */
export function yokoKindOf(name: string): string {
  return /模試|テスト|実判|判定/.test(name) ? '模試・テスト' : '講習';
}

/** 部門の一覧（要項に書かれている順。部門の書かれていない要項は「その他」）。 */
export function deptsOf(cards: CalCardInput[]): string[] {
  const out: string[] = [];
  for (const c of cards) {
    const d = c.dept || 'その他';
    if (!out.includes(d)) out.push(d);
  }
  return out;
}
