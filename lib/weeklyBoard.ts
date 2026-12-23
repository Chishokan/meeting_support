// 週礼の表（部門会議の事前共有に付ける、教室ごとの「生徒数」と「KKTSチェック」）。
// RED個別がスプレッドシート「【個別部門】月次チェック表」の日付タブで毎週書いていたものを、アプリに移す。
//   ・生徒数：教室×学年の実績、予算、体験生、当月の問合せ数、休会などのメモ。計・過不足・前週からの増減は計算で出す
//   ・KKTSチェック：その週に確認する項目（対象・項目・KKTS）を教室ごとに☑する。来週分の項目も並べておき、
//     次の週はそれが「今週分」になる（スプレッドシートの右側の列を、次の週の左側へ写していたのと同じ）
// 新しい週の表は、前の週（同じ部門で、開催日が前の事前共有）の値を初期値にする。変わったところだけ直せばよい。
//   引き継ぐもの：学年別の人数・予算・体験生・問合せ数・メモ（教室ごと）、KKTS の項目（来週分 → 今週分）
//   引き継がないもの：KKTS の☑（毎週付け直す）
//
// ★画面・API・テストのどこからでも読めるよう、ここには import を置かない（型と計算だけ）。
//   置き場は Supabase の dept_weekly_boards（supabase/migrations/0010_dept_weekly_boards.sql。lib/weeklyBoardStore.ts）。

/** 週礼の表を使う部門と、その教室（表の列の並び）。★部門・教室を増やすときはここを直す。 */
export const WEEKLY_BOARD_DEPTS: Record<string, string[]> = {
  // 並びはスプレッドシートの週タブと同じ。名前は数値報告（lib/numberReports.ts の CAMPUSES_BY_DEPT）とそろえる
  RED個別: ['西海大島教室', '大野教室', 'ネクスタ', '京町教室', '日野教室', '佐々教室', '広田教室'],
};

/** 表の行（学年）。上から高3 → 小2（スプレッドシートと同じ並び）。 */
export const BOARD_GRADES = ['高3', '高2', '高1', '中3', '中2', '中1', '小6', '小5', '小4', '小3', '小2'];

/** KKTS の対象の選択肢（自由入力も可）。 */
export const KKTS_TARGETS = ['中学生', '小学生', '高校生', '募集'];

export function boardCampuses(dept: string): string[] {
  return WEEKLY_BOARD_DEPTS[dept.trim()] ?? [];
}

export function hasWeeklyBoard(dept: string): boolean {
  return boardCampuses(dept).length > 0;
}

/** 列の見出しに出す短い教室名（「西海大島教室」→「大島」）。 */
export function shortCampus(c: string): string {
  return c.replace(/教室$/, '').replace(/^西海/, '');
}

// ---- 型 ----

export type KktsItem = {
  id: string; // ☑の結び付けに使う。項目の文言を直しても☑が外れないように、文言とは別に持つ
  target: string; // 対象（中学生・小学生・高校生・募集 など）
  group: string; // 項目（「①成果共有」など）
  item: string; // KKTS（「■UP/DOWN TEL」など）
};

/** 部門で1つの部分（KKTS の項目）。 */
export type BoardShared = {
  thisWeek: KktsItem[];
  nextWeek: KktsItem[];
};

/** 教室ごとの部分。数値は入力のまま文字で持つ（空欄と0を分けるため）。 */
export type CampusEntry = {
  grades: Record<string, string>; // 学年 → 人数
  budget: string; // 予算（目標の生徒数）
  trial: string; // 体験生
  inquiries: string; // 当月の問合せ数
  memo: string; // 休会など
  checks: Record<string, boolean>; // KKTS の項目ID → ☑
};

export type Board = {
  shared: BoardShared;
  campuses: Record<string, CampusEntry>;
};

/** 保存先の1行（部門で1つの部分は campus が空）。rev は保存のたびに1つ増える版数（競合の検知に使う）。 */
export type BoardRow = {
  preshareId: string;
  campus: string;
  data: unknown;
  updatedBy: string;
  updatedAt: string;
  rev: number;
};

// ---- 入力の整え ----

const MAX_ITEMS = 40;
const MAX_TEXT = 80;
const MAX_MEMO = 300;

function str(v: unknown, max: number): string {
  return String(v ?? '').replace(/\s+$/, '').slice(0, max);
}

/** 人数の欄：全角数字も受け付け、数字（と先頭のマイナス）だけにする。空欄は空のまま。 */
export function cleanCount(v: unknown): string {
  const t = String(v ?? '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[ー−－]/g, '-')
    .trim();
  const m = t.match(/^-?\d{1,5}/);
  return m ? String(Number(m[0])) : '';
}

export function emptyEntry(): CampusEntry {
  return { grades: {}, budget: '', trial: '', inquiries: '', memo: '', checks: {} };
}

export function cleanEntry(v: unknown): CampusEntry {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const g = (o.grades && typeof o.grades === 'object' ? o.grades : {}) as Record<string, unknown>;
  const c = (o.checks && typeof o.checks === 'object' ? o.checks : {}) as Record<string, unknown>;
  const grades: Record<string, string> = {};
  for (const k of BOARD_GRADES) {
    const n = cleanCount(g[k]);
    if (n) grades[k] = n;
  }
  const checks: Record<string, boolean> = {};
  for (const [k, on] of Object.entries(c).slice(0, MAX_ITEMS * 2)) if (on === true && k) checks[k.slice(0, 40)] = true;
  return {
    grades,
    budget: cleanCount(o.budget),
    trial: cleanCount(o.trial),
    inquiries: cleanCount(o.inquiries),
    memo: str(o.memo, MAX_MEMO),
    checks,
  };
}

function cleanItems(v: unknown): KktsItem[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: KktsItem[] = [];
  for (const raw of v.slice(0, MAX_ITEMS)) {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const it = { id: str(o.id, 40).trim(), target: str(o.target, MAX_TEXT), group: str(o.group, MAX_TEXT), item: str(o.item, MAX_TEXT) };
    if (!it.item.trim() && !it.group.trim()) continue;
    if (!it.id || seen.has(it.id)) it.id = newItemId(seen);
    seen.add(it.id);
    out.push(it);
  }
  return out;
}

export function cleanShared(v: unknown): BoardShared {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { thisWeek: cleanItems(o.thisWeek), nextWeek: cleanItems(o.nextWeek) };
}

let idSeq = 0;
/** KKTS の項目ID（短い文字列。同じ表の中で重ならなければよい）。 */
export function newItemId(taken: Set<string> = new Set()): string {
  for (;;) {
    idSeq = (idSeq + 1) % 1_000_000;
    const id = `k${Date.now().toString(36)}${idSeq.toString(36)}`;
    if (!taken.has(id)) return id;
  }
}

/** 保存先の行（同じ事前共有の分）を表にまとめる。 */
export function boardFromRows(dept: string, rows: BoardRow[]): Board {
  const campuses: Record<string, CampusEntry> = {};
  for (const c of boardCampuses(dept)) campuses[c] = emptyEntry();
  let shared: BoardShared = { thisWeek: [], nextWeek: [] };
  for (const r of rows) {
    if (!r.campus) shared = cleanShared(r.data);
    else if (r.campus in campuses) campuses[r.campus] = cleanEntry(r.data);
  }
  return { shared, campuses };
}

/**
 * 前の週の表から、新しい週の表（初期値）を作る。
 *   ・教室ごとの数値とメモはそのまま（変わったところだけ直す）
 *   ・☑は付け直す
 *   ・KKTS：前の週の「来週分」が今週分になる。来週分の欄は前の週の来週分を写しておく（直して使う）。
 *     前の週に来週分が無ければ、今週分をそのまま続ける
 */
export function carryOver(prev: Board): Board {
  const campuses: Record<string, CampusEntry> = {};
  for (const [c, e] of Object.entries(prev.campuses)) campuses[c] = { ...e, grades: { ...e.grades }, checks: {} };
  const base = prev.shared.nextWeek.length > 0 ? prev.shared.nextWeek : prev.shared.thisWeek;
  return {
    shared: {
      thisWeek: base.map((it) => ({ ...it })),
      nextWeek: prev.shared.nextWeek.map((it) => ({ ...it })),
    },
    campuses,
  };
}

// ---- 計算 ----

const num = (s: string | undefined) => (s && /^-?\d+$/.test(s) ? Number(s) : null);

/** 教室の学年の合計（1つも入っていなければ null）。 */
export function campusTotal(e: CampusEntry): number | null {
  let total = 0;
  let any = false;
  for (const g of BOARD_GRADES) {
    const n = num(e.grades[g]);
    if (n !== null) {
      total += n;
      any = true;
    }
  }
  return any ? total : null;
}

/** 過不足（計 − 予算）。どちらかが無ければ null。 */
export function shortfall(e: CampusEntry): number | null {
  const t = campusTotal(e);
  const b = num(e.budget);
  return t === null || b === null ? null : t - b;
}

/** 前の週からの増減（数えられないときは null）。 */
export function delta(now: string | number | null | undefined, before: string | number | null | undefined): number | null {
  const a = typeof now === 'number' ? now : num(now ?? undefined);
  const b = typeof before === 'number' ? before : num(before ?? undefined);
  return a === null || b === null ? null : a - b;
}

/** 行（学年・体験生 など）の全教室の合計。 */
export function rowSum(values: (string | number | null | undefined)[]): number | null {
  let total = 0;
  let any = false;
  for (const v of values) {
    const n = typeof v === 'number' ? v : num(v ?? undefined);
    if (n !== null) {
      total += n;
      any = true;
    }
  }
  return any ? total : null;
}

/** KKTS の☑の数（教室ごと・今週分のうち）。 */
export function checkedCount(shared: BoardShared, e: CampusEntry): number {
  return shared.thisWeek.filter((it) => e.checks[it.id]).length;
}

/** 議事録に添える、表の要約（文字）。会議の記録として、議事録の「報告・連絡事項」に貼れる形。 */
export function boardSummary(dept: string, b: Board): string {
  const cs = boardCampuses(dept);
  const lines: string[] = ['【生徒数】'];
  for (const c of cs) {
    const e = b.campuses[c] ?? emptyEntry();
    const t = campusTotal(e);
    const s = shortfall(e);
    if (t === null && !e.budget) continue;
    const parts = [`計 ${t ?? '-'}名`];
    if (e.budget) parts.push(`予算 ${e.budget}名`);
    if (s !== null) parts.push(`過不足 ${s > 0 ? '+' : ''}${s}`);
    if (e.trial) parts.push(`体験生 ${e.trial}名`);
    if (e.inquiries) parts.push(`問合せ ${e.inquiries}件`);
    lines.push(`・${shortCampus(c)}：${parts.join('／')}`);
  }
  if (b.shared.thisWeek.length > 0) {
    lines.push('【KKTS 未チェック】');
    let any = false;
    for (const c of cs) {
      const e = b.campuses[c] ?? emptyEntry();
      const left = b.shared.thisWeek.filter((it) => !e.checks[it.id]).map((it) => it.item || it.group);
      if (left.length > 0) {
        any = true;
        lines.push(`・${shortCampus(c)}：${left.join('、')}`);
      }
    }
    if (!any) lines.push('・すべての教室がチェック済み');
  }
  return lines.join('\n');
}

// ---- 同期（複数の画面から同じ表を直すとき） ----
// 教室の行は「直したセルだけ」を送る（BoardOp）。サーバは保存されている最新の行に重ねて保存するので、
// 同じ教室でも別のセルを直した人どうしは、互いの直しを消さない。
// 同じセルを、自分が見ていた値（base）から別の人が先に変えていたときは、上書きせずに競合として返す。
// path は 'grades.中3' 'budget' 'trial' 'inquiries' 'memo' 'checks.<項目ID>'。☑は 'on' ／ ''（外す）で表す。

export type BoardOp = { path: string; value: string; base: string };
export type BoardConflict = { path: string; mine: string; theirs: string };

const SCALAR = ['budget', 'trial', 'inquiries', 'memo'] as const;

/** そのセルのいまの値（☑は 'on' か ''）。知らない path は null。 */
export function readPath(e: CampusEntry, path: string): string | null {
  if ((SCALAR as readonly string[]).includes(path)) return e[path as (typeof SCALAR)[number]];
  const [head, key] = splitPath(path);
  if (head === 'grades' && BOARD_GRADES.includes(key)) return e.grades[key] ?? '';
  if (head === 'checks' && key) return e.checks[key] ? 'on' : '';
  return null;
}

function splitPath(path: string): [string, string] {
  const i = path.indexOf('.');
  return i < 0 ? [path, ''] : [path.slice(0, i), path.slice(i + 1)];
}

/** セルに値を入れた写し（元の行は変えない）。入れられない path なら元のまま。 */
export function writePath(e: CampusEntry, path: string, value: string): CampusEntry {
  if ((SCALAR as readonly string[]).includes(path)) {
    const v = path === 'memo' ? str(value, MAX_MEMO) : cleanCount(value);
    return { ...e, [path]: v };
  }
  const [head, key] = splitPath(path);
  if (head === 'grades' && BOARD_GRADES.includes(key)) {
    const grades = { ...e.grades };
    const n = cleanCount(value);
    if (n) grades[key] = n;
    else delete grades[key];
    return { ...e, grades };
  }
  if (head === 'checks' && key) {
    const checks = { ...e.checks };
    if (value) checks[key.slice(0, 40)] = true;
    else delete checks[key];
    return { ...e, checks };
  }
  return e;
}

// 比べるときは、入力の揺れ（全角・前後の空白）をそろえる。
function same(path: string, a: string, b: string): boolean {
  const norm = (v: string) => readPath(writePath(emptyEntry(), path, v), path) ?? v;
  return norm(a) === norm(b);
}

/**
 * 保存されている行（current）に、直したセル（ops）を重ねる。
 * 別の人が先にそのセルを変えていたら（current が base と違い、自分の値とも違う）、そのセルは入れずに競合として返す。
 */
export function applyOps(current: CampusEntry, ops: BoardOp[]): { entry: CampusEntry; applied: BoardOp[]; conflicts: BoardConflict[] } {
  let entry = current;
  const applied: BoardOp[] = [];
  const conflicts: BoardConflict[] = [];
  for (const op of ops.slice(0, 200)) {
    const now = readPath(entry, op.path);
    if (now === null) continue;
    if (!same(op.path, now, op.base) && !same(op.path, now, op.value)) {
      conflicts.push({ path: op.path, mine: op.value, theirs: now });
      continue;
    }
    entry = writePath(entry, op.path, op.value);
    applied.push(op);
  }
  return { entry, applied, conflicts };
}

/** 送られてきた ops を整える（形の違うものは落とす）。 */
export function cleanOps(v: unknown): BoardOp[] {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, 200)
    .map((o) => (o && typeof o === 'object' ? (o as Record<string, unknown>) : {}))
    .map((o) => ({ path: String(o.path ?? '').slice(0, 60), value: String(o.value ?? '').slice(0, MAX_MEMO), base: String(o.base ?? '').slice(0, MAX_MEMO) }))
    .filter((o) => readPath(emptyEntry(), o.path) !== null);
}

/** 競合のセルを人に見せる名前（「中3」「予算」「☑ ■再提案」）。 */
export function pathLabel(path: string, shared: BoardShared): string {
  const names: Record<string, string> = { budget: '予算', trial: '体験生', inquiries: '当月問合せ', memo: 'メモ' };
  if (names[path]) return names[path];
  const [head, key] = splitPath(path);
  if (head === 'grades') return key;
  if (head === 'checks') {
    const it = [...shared.thisWeek, ...shared.nextWeek].find((x) => x.id === key);
    return `KKTS ${it ? it.item || it.group : ''}`.trim();
  }
  return path;
}

// ---- はじめの値（前の週の表・スプレッドシートから写した週） ----

const dayNum = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000 : NaN);

/** 同じ週の会議とみなす開催日のずれ（日）。 */
export const SAME_WEEK_DAYS = 3;

/**
 * 表をまだ保存していない教室・項目に見せる値（init）と、増減の色に使う「前の週」（prev）を決める。
 *   saved … アプリに保存してある、この会議より前でいちばん新しい表（無ければ null）
 *   seeds … スプレッドシートから写した週（lib/weeklyBoardSeed.ts）
 *   day   … この会議の開催日（読めなければ空）
 * この会議と同じ週に写した表があれば、それをそのまま使う（☑も）。前の週は、保存した表と写した表のうち新しいほう。
 */
export function startingBoards(
  saved: { day: string; board: Board } | null,
  seeds: { day: string; board: Board }[],
  day: string,
): { prev: Board | null; init: Board | null } {
  const d = dayNum(day);
  const known = !Number.isNaN(d);
  const sameWeek = known ? seeds.find((s) => Math.abs(dayNum(s.day) - d) <= SAME_WEEK_DAYS) : undefined;
  const earlier = known ? seeds.filter((s) => dayNum(s.day) < d - SAME_WEEK_DAYS) : saved ? [] : seeds;
  let prev = saved;
  for (const s of earlier) {
    if (!prev || Number.isNaN(dayNum(prev.day)) || dayNum(s.day) > dayNum(prev.day)) prev = s;
  }
  // 保存した前の週が、写した同じ週の表より新しいことはない（同じ週なら写した表が今週分）
  const init = sameWeek ? sameWeek.board : prev ? carryOver(prev.board) : null;
  return { prev: prev?.board ?? null, init };
}

// ---- 数値報告（月次）の生徒数のはじめの値 ----

/** 1教室の、いちばん新しい週礼の生徒数と予算（day＝その会議の開催日。予算が空欄なら budget は空）。 */
export type LatestStudents = { day: string; grades: Record<string, string>; total: number; budget: string };

/**
 * 教室ごとに、until（YYYY-MM-DD）までの会議でいちばん新しい生徒数を選ぶ（数値報告の初期値に使う）。
 *   rows  … アプリに保存した表の、教室の行（どの会議の分が混ざっていてもよい）
 *   seeds … スプレッドシートから写した週。同じ週に保存した表があれば、保存したほうを使う
 * 人数が1つも入っていない行は飛ばして、その前の会議を見る。無い教室は入れない。
 */
export function latestStudents(
  dept: string,
  rows: { campus: string; day: string; data: unknown }[],
  seeds: { day: string; board: Board }[],
  until: string,
): Record<string, LatestStudents> {
  const pick = (list: { day: string; entry: CampusEntry }[]): LatestStudents | null => {
    let best: LatestStudents | null = null;
    for (const { day, entry } of list) {
      const total = campusTotal(entry);
      if (Number.isNaN(dayNum(day)) || day > until || total === null || total <= 0) continue;
      if (!best || day > best.day) best = { day, grades: entry.grades, total, budget: entry.budget };
    }
    return best;
  };
  const out: Record<string, LatestStudents> = {};
  for (const c of boardCampuses(dept)) {
    const saved = pick(rows.filter((r) => r.campus === c).map((r) => ({ day: r.day, entry: cleanEntry(r.data) })));
    const seed = pick(seeds.map((s) => ({ day: s.day, entry: s.board.campuses[c] ?? emptyEntry() })));
    const best = saved && seed && dayNum(seed.day) - dayNum(saved.day) > SAME_WEEK_DAYS ? seed : saved ?? seed;
    if (best) out[c] = best;
  }
  return out;
}
