// ダッシュボードの「実施期間中の要項」を、週間カレンダー風に出すための計算（画面は components/YokoWeek.tsx）。
// 上に1週間の日付、下段にその週に実施中・実施予定の講座（要項の中の講座・コース）を帯で並べ、名前と金額を添える。
//
// ★画面・API・テストのどこからでも読めるよう、ここには import を置かない（型と計算だけ）。
//   要項の読み取り（lib/yokoCards.ts）は、講座の日程の帯を scheduleSpans で作る。

/** 期間（両端を含む。'YYYY-MM-DD'）。 */
export type Span = { start: string; end: string };

/** 週のはじまり（0＝日曜、1＝月曜）。土日の講座が週の右端にまとまるよう、月曜はじまりにしている。 */
export const WEEK_STARTS_ON = 1;
/** 次の週へ進められる上限（週）。要項カードは開始30日前から出るので、それより少し先まで。 */
export const MAX_WEEKS_AHEAD = 8;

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

/** その日を含む週の、はじめの日。 */
export function weekStartOf(s: string, startsOn = WEEK_STARTS_ON): string {
  return addDays(s, -((dowOf(s) - startsOn + 7) % 7));
}

/** 週の7日分。 */
export function weekDays(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** 日付の見出し（'12/2' と '水'）。 */
export function dayLabel(s: string): { md: string; dow: string; dowIndex: number } {
  const i = dowOf(s);
  return { md: `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`, dow: DOW[i], dowIndex: i };
}

/** 週の範囲の見出し（'11/30（月）〜12/6（日）'）。 */
export function weekRangeLabel(start: string): string {
  const a = dayLabel(start);
  const b = dayLabel(addDays(start, 6));
  return `${a.md}（${a.dow}）〜${b.md}（${b.dow}）`;
}

// ---- 日程から期間（帯）を取る ------------------------------------------------

const DATE_RE = /(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/g;
// 2つの日付のあいだにこれがあれば「〜までの期間」。無ければ別々の日（「12月6日・12月13日」）。
const RANGE_RE = /[〜～~]|から|[‐－–—―]/;

/**
 * 「日程：」の行から、講座の期間（帯）を取る。
 *   「9月12日（土）〜10月17日（土）」→ 9/12〜10/17 の1本
 *   「12月6日（土）・12月13日（土）」→ 12/6 と 12/13 の2本（あいだの日は帯にしない）
 *   「12月26日〜12月28日、1月4日〜1月6日」→ 2本
 * 年の扱いは lib/yokoCards.ts の datesInSchedule と同じ（行の先頭の年を引き継ぎ、12月→1月だけ繰り上げる）。
 * 重なる・続いている帯は1本にまとめる。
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

/** 重なる・続いている帯を1本にまとめ、早い順に並べる。 */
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

// ---- 1週間に並べる -----------------------------------------------------------

export type WeekFee = { audience: string; text: string };

/** 要項カード（app/api/yoko-qa の cards）のうち、週の表示に使うところ。 */
export type WeekCardInput = {
  file: string;
  title: string;
  fullTitle: string;
  grades: string;
  period: string;
  kind: string;
  daysUntilStart: number | null;
  startYmd?: string | null;
  endYmd?: string | null;
  items: { name: string; when: string; startYmd: string | null; fees: WeekFee[]; spans?: Span[] }[];
  wholeFees: WeekFee[];
};

/** 帯の状態：now＝今日が期間の中、soon＝これから、done＝この週のうちに終わった。 */
export type BarState = 'now' | 'soon' | 'done';

/** 週の中の帯1本。from・to は週の列（0〜6、両端を含む）。 */
export type WeekBar = { from: number; to: number; cutStart: boolean; cutEnd: boolean; state: BarState };

export type WeekRow = { name: string; when: string; fees: WeekFee[]; bars: WeekBar[]; state: BarState };

export type WeekGroup<C extends WeekCardInput = WeekCardInput> = {
  card: C;
  rows: WeekRow[];
  undated: number; // 日程が未定で、カレンダーに置けない講座の数
};

function stateOf(s: Span, today: string): BarState {
  if (s.end < today) return 'done';
  if (s.start > today) return 'soon';
  return 'now';
}

/** 講座の帯。spans が無い（古い API）ときは開始日の1日だけにする。 */
function itemSpans(it: WeekCardInput['items'][number]): Span[] {
  if (it.spans && it.spans.length > 0) return it.spans;
  return it.startYmd ? [{ start: it.startYmd, end: it.startYmd }] : [];
}

/**
 * 要項カードを、1週間（weekStart から7日）に並べる。
 * その週に日程のある講座だけを行にし、行の無い要項は出さない。
 * 講座の内訳が読めなかった要項は、要項全体の期間を1本の帯にする。
 */
export function layoutWeek<C extends WeekCardInput>(cards: C[], weekStart: string, today: string): WeekGroup<C>[] {
  const weekEnd = addDays(weekStart, 6);
  const groups: WeekGroup<C>[] = [];

  for (const card of cards) {
    const items =
      card.items.length > 0
        ? card.items
        : card.startYmd && card.endYmd
          ? [{ name: card.title, when: card.period, startYmd: card.startYmd, fees: [], spans: [{ start: card.startYmd, end: card.endYmd }] }]
          : [];
    let undated = 0;
    const rows: WeekRow[] = [];
    for (const it of items) {
      const spans = itemSpans(it);
      if (spans.length === 0) {
        undated++;
        continue;
      }
      const bars: WeekBar[] = spans
        .filter((s) => s.end >= weekStart && s.start <= weekEnd)
        .map((s) => ({
          from: dayDiff(weekStart, s.start < weekStart ? weekStart : s.start),
          to: dayDiff(weekStart, s.end > weekEnd ? weekEnd : s.end),
          cutStart: s.start < weekStart,
          cutEnd: s.end > weekEnd,
          state: stateOf(s, today),
        }));
      if (bars.length === 0) continue;
      const state: BarState = bars.some((b) => b.state === 'now')
        ? 'now'
        : bars.some((b) => b.state === 'soon')
          ? 'soon'
          : 'done';
      rows.push({ name: it.name, when: it.when, fees: it.fees, bars, state });
    }
    if (rows.length === 0) continue;
    rows.sort((a, b) => a.bars[0].from - b.bars[0].from);
    groups.push({ card, rows, undated });
  }
  return groups;
}

/** 次の週へ何週まで進めるか：いちばん遅い講座の終わりの週まで（MAX_WEEKS_AHEAD まで）。 */
export function maxWeekOffset(cards: WeekCardInput[], today: string, cap = MAX_WEEKS_AHEAD): number {
  let last = today;
  for (const c of cards) {
    if (c.endYmd && c.endYmd > last) last = c.endYmd;
    for (const it of c.items) for (const s of itemSpans(it)) if (s.end > last) last = s.end;
  }
  const weeks = Math.floor(dayDiff(weekStartOf(today), weekStartOf(last)) / 7);
  return Math.max(0, Math.min(cap, weeks));
}

/**
 * 同じ要項の講座を、日が重ならないものどうし同じ段に詰める（カレンダーのように縦を短くする）。
 * 講座の文字は最初の帯から最後の帯の列まで使うので、その範囲が重ならないものだけを同じ段にする。
 * rows は週の中で早い順に並んでいること（layoutWeek の並び）。
 */
export function packLanes(rows: WeekRow[]): WeekRow[][] {
  const lanes: { end: number; rows: WeekRow[] }[] = [];
  for (const r of rows) {
    const from = r.bars[0].from;
    const to = r.bars[r.bars.length - 1].to;
    const lane = lanes.find((l) => l.end < from);
    if (lane) {
      lane.rows.push(r);
      lane.end = to;
    } else {
      lanes.push({ end: to, rows: [r] });
    }
  }
  return lanes.map((l) => l.rows);
}

/** 帯の日付の文字（'12/5（土）'・'12/26〜12/29'）。週のはじめの日と列から作る。 */
export function barDateLabel(weekStart: string, b: WeekBar): string {
  const a = dayLabel(addDays(weekStart, b.from));
  if (b.from === b.to) return `${a.md}（${a.dow}）`;
  return `${a.md}〜${dayLabel(addDays(weekStart, b.to)).md}`;
}
