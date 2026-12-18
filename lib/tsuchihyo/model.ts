// 通知表（成績管理 /tsuchihyo）の決まりと計算。画面・API・テストから使う（ここは import を持たない＝ npm test でそのまま動く）。
//
//   通知表の行（TsuRecord） … 1行＝年度×学期×生徒1人。9教科の評定（1〜5）。生徒は名簿の student_id で結ぶ（氏名は持たない）
//   受付（TsuIntake）       … 生徒・保護者が送信ページ（/t/…）から送った1件。職員が確かめて確定すると通知表の行になる
//
// ★使える部門は ./access.ts。保存は ./store.ts（成績管理DB の「通知表」「通知表受付」タブ）。

// ---- 教科 -----------------------------------------------------------------

// 並びは成績管理（模試）と同じ 国語・英語・数学・社会・理科 に、実技4教科を続ける。
// ★技術・家庭は1つの評定（技家）。前のアプリ（rating）は「家庭科」「技術」の2列に同じ値を入れていて、合計で二重に数えていた。
export const SUBJECTS = [
  { key: 'ja', name: '国語' }, { key: 'en', name: '英語' }, { key: 'ma', name: '数学' }, { key: 'so', name: '社会' }, { key: 'sc', name: '理科' },
  { key: 'mu', name: '音楽' }, { key: 'ar', name: '美術' }, { key: 'pe', name: '保体' }, { key: 'tk', name: '技家' },
] as const;

export type SubjectKey = (typeof SUBJECTS)[number]['key'];
export const SUBJECT_KEYS = SUBJECTS.map((x) => x.key) as SubjectKey[];
export const SUBJECT_NAMES = Object.fromEntries(SUBJECTS.map((x) => [x.key, x.name])) as Record<SubjectKey, string>;
export const MAIN_KEYS: SubjectKey[] = ['ja', 'en', 'ma', 'so', 'sc'];

/** 評定。1〜5 の整数。評定の無い教科は null。 */
export type Ratings = Record<SubjectKey, number | null>;

export function emptyRatings(): Ratings {
  const r = {} as Ratings;
  for (const k of SUBJECT_KEYS) r[k] = null;
  return r;
}

// ---- 年度・学期・学年 -------------------------------------------------------

// 3学期制だけ（通っている中学校に2学期制が出てきたら、ここに 前期・後期 を足す）。
export const TERMS = ['1学期', '2学期', '3学期'] as const;
export type Term = (typeof TERMS)[number];
export const GRADES = ['中1', '中2', '中3'] as const;

export function isTerm(v: unknown): v is Term {
  return (TERMS as readonly string[]).includes(String(v));
}

function jstParts(d: Date): { y: number; m: number } {
  const t = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1 };
}

/** その日の年度（4月始まり。日本時間）。 */
export function schoolYearOf(d: Date): number {
  const { y, m } = jstParts(d);
  return m >= 4 ? y : y - 1;
}

/** その日に集めている通知表の学期。4〜9月＝1学期（7月に配る）、10〜1月＝2学期（12月に配り、1月まで集める）、2〜3月＝3学期。 */
export function termOf(d: Date): Term {
  const { m } = jstParts(d);
  if (m >= 4 && m <= 9) return '1学期';
  if (m >= 10 || m === 1) return '2学期';
  return '3学期';
}

/** 1つ前の学期（1学期の前は、前の年度の3学期）。 */
export function prevTerm(year: number, term: Term): { year: number; term: Term } {
  const i = TERMS.indexOf(term);
  return i <= 0 ? { year: year - 1, term: '3学期' } : { year, term: TERMS[i - 1] };
}

/** 行のID。同じ「年度＋学期＋student_id」は同じIDになるので、保存し直すと上書きになる。 */
export function recordId(year: number, term: Term, studentId: string): string {
  return `${year}-${TERMS.indexOf(term) + 1}-${studentId}`;
}

// ---- 型 -------------------------------------------------------------------

export const SOURCES = ['読み取り', '手入力', '生徒送信'] as const;
export type Source = (typeof SOURCES)[number];

export type TsuRecord = {
  id: string;
  year: number;
  term: Term;
  studentId: string;
  dept: string;    // 確定した時点の名簿の部門・校舎・学年を写す（進級しても当時の学年が残る）
  campus: string;
  grade: string;
  ratings: Ratings;
  fileId: string;  // 元画像（Drive のファイルID）。手入力なら空
  source: Source;
  createdAt: string; createdBy: string; updatedAt: string; updatedBy: string;
};

export type IntakeStatus = '確認待ち' | '済' | '取消';

export type TsuIntake = {
  id: string;
  at: string;       // 受付日時（日本時間）
  year: number;
  term: Term;
  campus: string;
  grade: string;
  name: string;     // 送った人が入れた名前（名簿の生徒に結ぶためだけに使う。通知表の行には写さない）
  fileId: string;
  ratings: Ratings | null; // AI が読んだ評定。読めなかったら null
  status: IntakeStatus;
  updatedAt: string; updatedBy: string;
};

/** 名簿の生徒（画面に渡す分だけ）。 */
export type TsuStudent = { studentId: string; dept: string; campus: string; school: string; grade: string; name: string };

// ---- 評定の検査 -------------------------------------------------------------

/** 1つの評定を読む。空 → null、1〜5 → その数、それ以外 → 'bad'。全角の数字も読む。 */
export function parseRating(v: unknown): number | null | 'bad' {
  if (v == null) return null;
  const t = String(v).normalize('NFKC').trim();
  if (t === '') return null;
  if (!/^[1-5]$/.test(t)) return 'bad';
  return Number(t);
}

export function cleanRatings(input: unknown): { ok: true; value: Ratings } | { ok: false; reason: 'bad_rating'; subject: string } {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out = emptyRatings();
  for (const k of SUBJECT_KEYS) {
    const r = parseRating(o[k]);
    if (r === 'bad') return { ok: false, reason: 'bad_rating', subject: SUBJECT_NAMES[k] };
    out[k] = r;
  }
  return { ok: true, value: out };
}

/** AI の返事など、信用できない入力から評定を拾う。読めない値は捨てて null にする（エラーにしない）。 */
export function looseRatings(input: unknown): Ratings {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out = emptyRatings();
  for (const k of SUBJECT_KEYS) {
    const r = parseRating(o[k]);
    out[k] = r === 'bad' ? null : r;
  }
  return out;
}

export function filledCount(r: Ratings): number {
  return SUBJECT_KEYS.filter((k) => r[k] != null).length;
}

/** 9教科の合計。9教科そろっていなければ null（欠けたまま足すと低く見える）。 */
export function total9(r: Ratings): number | null {
  if (filledCount(r) < SUBJECT_KEYS.length) return null;
  return SUBJECT_KEYS.reduce((a, k) => a + (r[k] ?? 0), 0);
}

/** 5教科（国英数社理）の合計。5教科そろっていなければ null。 */
export function total5(r: Ratings): number | null {
  if (MAIN_KEYS.some((k) => r[k] == null)) return null;
  return MAIN_KEYS.reduce((a, k) => a + (r[k] ?? 0), 0);
}

// ---- AI の読み取り結果 -------------------------------------------------------

export type Extracted = { ratings: Ratings; note: string };

/** AI の返事（lib/tsuchihyo/extract.ts の record_ratings）→ 9教科の評定。技術・家庭が分かれていて値が違うときは技家を空にして、職員に決めてもらう。 */
export function fromAiInput(input: unknown): Extracted {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const get = (k: string) => { const r = parseRating(o[k]); return r === 'bad' ? null : r; };
  const r = emptyRatings();
  r.ja = get('kokugo'); r.en = get('eigo'); r.ma = get('sugaku'); r.so = get('shakai'); r.sc = get('rika');
  r.mu = get('ongaku'); r.ar = get('bijutsu'); r.pe = get('hotai');
  let note = '';
  const gika = get('gika');
  const gi = get('gijutsu');
  const ka = get('katei');
  if (gika != null) r.tk = gika;
  else if (gi != null && ka != null && gi !== ka) { r.tk = null; note = `技術 ${gi}・家庭 ${ka} と分かれています。技家の評定を決めて入れてください。`; }
  else r.tk = gi ?? ka;
  return { ratings: r, note };
}

// ---- 前の学期との差 ----------------------------------------------------------

export type Diff = { up: SubjectKey[]; down: SubjectKey[]; delta: Partial<Record<SubjectKey, number>> };

/** 前の学期とくらべる。両方に評定のある教科だけを見る。 */
export function diffRatings(cur: Ratings, prev: Ratings | null | undefined): Diff {
  const d: Diff = { up: [], down: [], delta: {} };
  if (!prev) return d;
  for (const k of SUBJECT_KEYS) {
    const a = cur[k];
    const b = prev[k];
    if (a == null || b == null) continue;
    d.delta[k] = a - b;
    if (a > b) d.up.push(k);
    if (a < b) d.down.push(k);
  }
  return d;
}

/** 読み違いを疑う教科：前の学期から2以上動いた教科。 */
export function suspicious(cur: Ratings, prev: Ratings | null | undefined): SubjectKey[] {
  const d = diffRatings(cur, prev);
  return SUBJECT_KEYS.filter((k) => Math.abs(d.delta[k] ?? 0) >= 2);
}

export function findRecord(records: TsuRecord[], year: number, term: Term, studentId: string): TsuRecord | undefined {
  const id = recordId(year, term, studentId);
  return records.find((r) => r.id === id);
}

export function prevRecord(records: TsuRecord[], year: number, term: Term, studentId: string): TsuRecord | undefined {
  const p = prevTerm(year, term);
  return findRecord(records, p.year, p.term, studentId);
}

// ---- 名簿との照合 -----------------------------------------------------------

/**
 * 送った人が入れた名前から、名簿の候補を並べる。norm は氏名をそろえる関数（lib/eventList/model.ts の normName を渡す）。
 * 並びは 1) 氏名がぴったり＋校舎・学年も同じ 2) 氏名がぴったり 3) 氏名の一部が同じ（姓だけ・名だけ）で校舎が同じ。
 * sure は「1人に決まった」（ぴったりが1人だけ）。
 */
export function matchStudents(
  name: string, campus: string, grade: string, students: TsuStudent[], norm: (v: unknown) => string,
): { list: TsuStudent[]; sure: boolean } {
  const key = norm(name);
  if (!key) return { list: [], sure: false };
  const exact = students.filter((st) => norm(st.name) === key);
  const score = (st: TsuStudent) => (st.campus === campus ? 2 : 0) + (st.grade === grade ? 1 : 0);
  exact.sort((a, b) => score(b) - score(a));
  const best = exact.filter((st) => score(st) === (exact[0] ? score(exact[0]) : -1));
  const part = key.length >= 2
    ? students.filter((st) => !exact.includes(st) && st.campus === campus && (norm(st.name).includes(key) || key.includes(norm(st.name))))
    : [];
  return { list: [...exact, ...part], sure: exact.length >= 1 && best.length === 1 };
}

// ---- 一覧・CSV -------------------------------------------------------------

export type ListRow = { student: TsuStudent; record: TsuRecord | null; prev: TsuRecord | null; diff: Diff };

export function listRows(students: TsuStudent[], records: TsuRecord[], year: number, term: Term): ListRow[] {
  const cur = new Map(records.filter((r) => r.year === year && r.term === term).map((r) => [r.studentId, r]));
  const p = prevTerm(year, term);
  const prev = new Map(records.filter((r) => r.year === p.year && r.term === p.term).map((r) => [r.studentId, r]));
  return students.map((student) => {
    const record = cur.get(student.studentId) ?? null;
    const pr = prev.get(student.studentId) ?? null;
    return { student, record, prev: pr, diff: record ? diffRatings(record.ratings, pr?.ratings) : { up: [], down: [], delta: {} } };
  });
}

export function submitRate(rows: ListRow[]): { done: number; all: number; rate: number } {
  const done = rows.filter((r) => r.record).length;
  return { done, all: rows.length, rate: rows.length ? done / rows.length : 0 };
}

function csvCell(v: unknown): string {
  const t = String(v ?? '');
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function rowsToCsv(rows: ListRow[], year: number, term: Term): string {
  const head = ['年度', '学期', '校舎', '学年', '中学校', '氏名', ...SUBJECTS.map((x) => x.name), '9教科計', '5教科計', '上がった教科', '下がった教科', '入力'];
  const lines = rows.map(({ student, record, diff }) => [
    year, term, student.campus, student.grade, student.school, student.name,
    ...SUBJECT_KEYS.map((k) => record?.ratings[k] ?? ''),
    record ? total9(record.ratings) ?? '' : '', record ? total5(record.ratings) ?? '' : '',
    diff.up.map((k) => SUBJECT_NAMES[k]).join('・'), diff.down.map((k) => SUBJECT_NAMES[k]).join('・'),
    record?.source ?? '未提出',
  ].map(csvCell).join(','));
  return '﻿' + [head.join(','), ...lines].join('\r\n') + '\r\n';
}
