// 本番レベル模試の問題を、前に県全体で実施したときの集計（過去の実施データ）。
// 本番レベル模試は智翔館の塾生だけが受けるが、問題は前に長崎県統一模試として県全体で実施したものなので、そのときの
// 全県の平均点・標準偏差・度数分布・設問別の平均正答率を借りて、偏差値・県内のおよその順位・設問別の県平均を出す。
// 「模試の設定」の［この実施データを使う］で回の設定（outside.ref）に結ぶ。
//
// 出典：長崎県統一模試 中学3年 秋期模試（2023年10月実施。主催・長崎学習塾協会）
//   ・全県の平均点・標準偏差（得点順の一覧の上の表）と、所属内（その年の智翔館）の平均点：帳票（紙）から読み取った
//   ・度数分布（五教科25点・三教科15点・教科5点きざみ。教科ごとの人数は欠席などで少し違う）：帳票の度数分布表から読み取り、
//     スプレッドシート「2024三高高専本番レベル模試入力シート」の「202310月データ」タブと同じ値であることを確かめた
//     （そのタブの三教科の列は五教科の人数の写しになっているので、三教科は帳票の値を使う。三教科の標準偏差もタブの 49.9 ではなく帳票の 48.6）
//   ・設問別の平均の得点率：同じスプレッドシートの「成績表 のコピー」タブの「平均」（2024年の本番レベル模試の成績表。
//     本番レベル模試の大問の並びに合わせてある）。英語4の配点はタブでは33だが、合計が100点になる 32 にした
//   生徒ごとの行（氏名・得点）は読んでいない。読み取りは、度数分布から出した平均点・標準偏差が帳票の値と合うことで確かめた（テスト）。
// ★別の年の問題を使う回が来たら、PAST_EXAMS に1つ足す。
//
// ★テストからも読めるよう、ここには import を置かない（型だけ）。

import type { StatKey, SubjectKey } from './model';

export type PastQuestion = {
  no: string;    // 大問の番号（「1」、まとめた行は「1・2」）
  label: string; // 出題内容
  max: number;   // 配点
  rate: number;  // 全県の平均の得点率（%）
};

export type PastExam = {
  id: string;
  label: string;    // 例「長崎県統一模試 秋期模試 2023年10月」
  held: string;     // 実施した年月（YYYY-MM）
  organizer: string;
  mean: Record<StatKey, number>;     // 全県の平均点
  sd: Record<StatKey, number>;       // 全県の標準偏差
  ownMean: Record<StatKey, number>;  // 所属内（その年の智翔館）の平均点
  step: Record<StatKey, number>;     // 度数分布のきざみ（いちばん下だけ 0〜step、あとは step×k+1〜step×(k+1)）
  bins: Record<StatKey, number[]>;   // 度数分布の人数（低い点から）
  questions: Record<SubjectKey, PastQuestion[]>;
  questionsSource: string; // 設問別の平均の出どころ（画面の注に出す）
  /**
   * 教科ごとの「資料の平均点・分布に足す点」の初期値（回の設定 outside.shift が無いとき）。
   * 問題が資料と違う教科で、資料をずらして偏差値・県内順位の基準にするときに使う。
   */
  defaultShift?: Partial<Record<SubjectKey, number>>;
};

// 度数分布表の人数は帳票と同じ「高い点から」の並びで書き、下で低い点からに並べかえる
const HIGH_FIRST: Record<StatKey, number[]> = {
  //   96〜100 91〜95 … 6〜10 0〜5
  ja: [0, 6, 16, 37, 52, 67, 86, 67, 77, 87, 68, 56, 50, 45, 25, 24, 17, 7, 4, 1],
  en: [12, 31, 31, 33, 47, 52, 64, 58, 60, 62, 48, 56, 53, 51, 55, 39, 30, 9, 2, 0],
  ma: [0, 0, 0, 1, 1, 5, 14, 19, 37, 65, 74, 99, 114, 78, 83, 69, 53, 38, 29, 10],
  so: [1, 2, 7, 21, 37, 53, 71, 80, 61, 87, 80, 69, 56, 65, 46, 28, 13, 8, 2, 0],
  sc: [0, 3, 10, 14, 25, 45, 33, 57, 55, 77, 71, 76, 82, 86, 58, 45, 31, 11, 8, 0],
  //   286〜300 … 16〜30 0〜15
  k3: [0, 0, 3, 8, 22, 42, 64, 66, 78, 106, 71, 88, 69, 51, 47, 50, 19, 7, 2, 0],
  //   476〜500 … 26〜50 0〜25
  k5: [0, 0, 2, 12, 23, 43, 41, 87, 84, 79, 103, 80, 63, 72, 44, 31, 22, 6, 1, 0],
};
const lowFirst = (m: Record<StatKey, number[]>) =>
  Object.fromEntries(Object.entries(m).map(([k, v]) => [k, [...v].reverse()])) as Record<StatKey, number[]>;

export const PAST_EXAMS: PastExam[] = [
  {
    id: 'shuki-2023-10',
    label: '長崎県統一模試 秋期模試 2023年10月',
    held: '2023-10',
    organizer: '長崎学習塾協会',
    mean: { ja: 55.4, en: 54.5, ma: 36.3, so: 51.8, sc: 46.7, k3: 145.9, k5: 244.8 },
    sd: { ja: 18.2, en: 21.7, ma: 15.0, so: 17.2, sc: 18.0, k3: 48.6, k5: 79.3 },
    ownMean: { ja: 54.8, en: 53.4, ma: 35.1, so: 50.6, sc: 44.6, k3: 143.2, k5: 238.3 },
    step: { ja: 5, en: 5, ma: 5, so: 5, sc: 5, k3: 15, k5: 25 },
    bins: lowFirst(HIGH_FIRST),
    questions: {
      ja: [
        { no: '1', label: '文学的文章の読解', max: 31, rate: 59 },
        { no: '2', label: '古文の読解', max: 17, rate: 44 },
        { no: '3', label: '説明的文章の読解', max: 34, rate: 55 },
        { no: '4', label: '資料の読みとり', max: 18, rate: 60 },
      ],
      en: [
        { no: '1', label: '聞き取りテスト', max: 27, rate: 65 },
        { no: '2', label: '対話文', max: 30, rate: 61 },
        { no: '3', label: '英作文', max: 11, rate: 53 },
        { no: '4', label: '長文読解', max: 32, rate: 40 },
      ],
      ma: [
        { no: '1', label: '小問集合（計算）', max: 30, rate: 60 },
        { no: '2', label: '資料の整理、確率', max: 14, rate: 42 },
        { no: '3', label: '2次関数のグラフ', max: 15, rate: 35 },
        { no: '4', label: '平面・空間融合問題', max: 16, rate: 22 },
        { no: '5', label: '平面図形', max: 13, rate: 22 },
        { no: '6', label: '数学的思考力を問う問題', max: 12, rate: 8 },
      ],
      so: [
        { no: '1', label: '江戸時代までの歴史', max: 23, rate: 48 },
        { no: '2', label: '明治からの歴史', max: 19, rate: 47 },
        { no: '3', label: '日本地理', max: 24, rate: 50 },
        { no: '4', label: '現代社会', max: 17, rate: 53 },
        { no: '5', label: '憲法と人権', max: 17, rate: 50 },
      ],
      sc: [
        { no: '1', label: '生物の分類', max: 15, rate: 67 },
        { no: '2', label: '力とばね', max: 15, rate: 42 },
        { no: '3', label: '物質の性質', max: 19, rate: 56 },
        { no: '4', label: '火山と火成岩', max: 18, rate: 57 },
        { no: '5', label: '電流と磁界', max: 18, rate: 44 },
        { no: '6', label: '気体の性質', max: 15, rate: 46 },
      ],
    },
    questionsSource: '2024年の本番レベル模試の成績表の平均',
    // 2026年11月の本番レベル模試の数学は問題が資料と違う。塾内の結果を見て、資料の数学の平均点・分布に＋9点したもの
    // （平均 36.3 → 45.3。標準偏差 15.0 はそのまま）を偏差値・県内順位（推定）の基準にする（2026-11-30。はじめ＋5点、さらに＋4点）。
    // 大問ごとの正解率は塾内の結果をそのまま使う
    defaultShift: { ma: 9 },
  },
];

export function pastExamById(id: string | null | undefined): PastExam | undefined {
  return id ? PAST_EXAMS.find((p) => p.id === id) : undefined;
}

/** その教科（五教科・三教科）の人数＝度数分布の合計。 */
export function pastN(p: PastExam, key: StatKey): number {
  return Math.round(p.bins[key].reduce((a, n) => a + n, 0)); // ずらした分布は人数が小数になるので丸める
}

/** 満点（度数分布のいちばん上の階級の上端）。 */
export function pastMax(p: PastExam, key: StatKey): number {
  return p.step[key] * p.bins[key].length;
}

/** 得点が入る階級（低い点から 0, 1, …）。いちばん下の階級だけ 0〜step（ほかは step×k+1〜step×(k+1)）。 */
export function pastBinOf(step: number, score: number): number {
  return score <= step ? 0 : Math.ceil(score / step) - 1;
}

/** 階級の範囲（下端・上端。どちらも含む）。 */
export function pastBinRange(step: number, i: number): [number, number] {
  return [i === 0 ? 0 : step * i + 1, step * (i + 1)];
}

/**
 * 県内のおよその順位：その得点より上の人数＋1。同じ階級の中の人数は、となりの階級の人数に合わせて
 * 階級の下の端から上の端へなだらかに増える（減る）とみて数える（均等に散らばるとみるより、帳票の県内順位に近い）。
 * 満点が違う（回の設定が100点・300点・500点でない）ときや得点が無いときは null。
 */
export function pastRank(p: PastExam, key: StatKey, score: number | null | undefined, max?: number): { rank: number; n: number } | null {
  if (score == null || !Number.isFinite(score)) return null;
  if (max != null && max !== pastMax(p, key)) return null;
  const step = p.step[key];
  const bins = p.bins[key];
  const i = Math.min(bins.length - 1, Math.max(0, pastBinOf(step, score)));
  const [lo, hi] = pastBinRange(step, i);
  let above = 0;
  for (let j = i + 1; j < bins.length; j++) above += bins[j];
  // 階級の中を連続とみる（下の端 lo-0.5 〜 上の端 hi+0.5）。密度は下の端で (前の階級＋この階級)/2、上の端で (この階級＋次の階級)/2
  const w = hi - lo + 1;
  const dl = ((bins[i - 1] ?? 0) + bins[i]) / 2;
  const dh = (bins[i] + (bins[i + 1] ?? 0)) / 2;
  const t = Math.min(w, Math.max(0, score + 0.5 - (lo - 0.5))); // 階級の下の端から本人の得点の上の端まで
  const total = dl * w + ((dh - dl) * w) / 2;
  const upper = dl * (w - t) + ((dh - dl) * (w * w - t * t)) / (2 * w);
  const frac = total > 0 ? upper / total : (w - t) / w;
  above += bins[i] * Math.min(1, Math.max(0, frac));
  return { rank: Math.round(above) + 1, n: pastN(p, key) };
}

/**
 * 回の大問（配点の並び）と、過去の実施データの設問（の行）を結ぶ。回の大問を前から足していき、
 * 実施データの行の配点とちょうど合えばその行に入れる（社会の「1・2」のように、2つの大問が1行になっていてもよい）。
 * 戻り値：実施データの行ごとの、回の大問の番号（0 から）の並び。合わなければ null（大問の数か配点が違う＝別の問題）。
 */
export function matchPastQuestions(examMaxes: number[], past: PastQuestion[]): number[][] | null {
  const out: number[][] = [];
  let i = 0;
  for (const q of past) {
    const group: number[] = [];
    let sum = 0;
    while (i < examMaxes.length && sum < q.max) { sum += examMaxes[i]; group.push(i); i++; }
    if (sum !== q.max || !group.length) return null;
    out.push(group);
  }
  return i === examMaxes.length ? out : null;
}

type SubjectsLike = { key: SubjectKey; questions: { max: number }[] }[];
type Shift = Partial<Record<SubjectKey, number | null>>;
type OutsideLike = { ref?: string; mean: Partial<Record<StatKey, number | null>>; sd: Partial<Record<StatKey, number | null>>; shift?: Shift };

/**
 * 回の大問が資料と合う教科。合わない教科は「問題が違う」とみる（足す点が無ければ資料を使わず、この回の結果だけで出す）。
 */
export function pastSubjectsMatched(subjects: SubjectsLike, p: PastExam): Record<SubjectKey, boolean> {
  const out = {} as Record<SubjectKey, boolean>;
  for (const k of Object.keys(p.questions) as SubjectKey[]) {
    const qs = subjects.find((s) => s.key === k)?.questions ?? [];
    out[k] = matchPastQuestions(qs.map((q) => q.max), p.questions[k]) != null;
  }
  return out;
}

/**
 * 教科ごとの「資料の平均点・分布に足す点」。回の設定（outside.shift）に入っていればそれ、無ければ資料の初期値（defaultShift）。
 * 問題が違う教科でも、足す点を決めれば「資料の平均点・分布をその点だけずらしたもの」を偏差値・県内順位の基準にできる。
 */
export function pastShift(outside: { shift?: Shift } | null | undefined, p: PastExam): Shift {
  return outside?.shift ?? p.defaultShift ?? {};
}

/**
 * 教科の資料の使い方。
 *   match：大問が資料と合う（資料の平均点・分布・設問別の平均を使う。足す点があればずらす）
 *   shift：大問は違うが、足す点が決まっている（資料の平均点・分布をずらして使う。設問別の平均は塾内の正解率）
 *   self ：大問が違い、足す点も無い（資料を使わず、この回の結果だけで出す）
 */
export function pastSubjectMode(subjects: SubjectsLike, p: PastExam, shift: Shift, k: SubjectKey): 'match' | 'shift' | 'self' {
  if (pastSubjectsMatched(subjects, p)[k]) return 'match';
  return shift[k] != null ? 'shift' : 'self';
}

/** 資料を使う項目か（三教科・五教科はいつも使う。教科は match・shift のとき）。 */
export function pastUsesKey(subjects: SubjectsLike, p: PastExam, key: StatKey, shift: Shift = {}): boolean {
  if (key === 'k3' || key === 'k5') return true;
  return pastSubjectMode(subjects, p, shift, key) !== 'self';
}

/**
 * 度数分布を点数だけずらす（階級の中は均等に散らばっているとみて、ずれた先の階級に分ける。満点を超える分はいちばん上、0点より下はいちばん下）。
 * 人数は小数になることがある（グラフ・順位の推定にはそのまま使う）。
 */
export function shiftBins(bins: number[], step: number, shift: number): number[] {
  if (!shift) return [...bins];
  const out = bins.map(() => 0);
  const last = bins.length - 1;
  bins.forEach((c, i) => {
    if (!c) return;
    const [lo, hi] = pastBinRange(step, i);
    const w = hi - lo + 1;
    for (let v = lo; v <= hi; v++) {
      const s = Math.min(step * bins.length, Math.max(0, v + shift));
      out[Math.min(last, pastBinOf(step, s))] += c / w;
    }
  });
  return out;
}

const K3_SUBJECTS: SubjectKey[] = ['ja', 'en', 'ma'];
const K5_SUBJECTS: SubjectKey[] = ['ja', 'en', 'ma', 'so', 'sc'];

/**
 * 項目ごとの足す点。教科はその教科の足す点、三教科（国英数）・五教科は、ふくまれる教科の足す点の合計
 * （数学に＋9点なら、三教科・五教科の平均点・分布も＋9点）。
 */
export function statShift(shift: Shift, key: StatKey): number {
  const sum = (ks: SubjectKey[]) => ks.reduce((a, k) => a + (shift[k] ?? 0), 0);
  if (key === 'k3') return sum(K3_SUBJECTS);
  if (key === 'k5') return sum(K5_SUBJECTS);
  return shift[key] ?? 0;
}

/** 足す点を入れた資料（教科・三教科・五教科の平均点と度数分布をずらす。標準偏差はそのまま）。足す点が無ければそのまま返す。 */
export function adjustPast(p: PastExam, shift: Shift): PastExam {
  const keys = (Object.keys(p.mean) as StatKey[]).filter((k) => statShift(shift, k));
  if (!keys.length) return p;
  const mean = { ...p.mean };
  const bins = { ...p.bins };
  for (const k of keys) {
    const d = statShift(shift, k);
    mean[k] = Math.round((p.mean[k] + d) * 10) / 10;
    bins[k] = shiftBins(p.bins[k], p.step[k], d);
  }
  return { ...p, mean, bins };
}

/**
 * 過去の実施データを結んだ回の、換算の平均点・標準偏差を教科ごとの使い方に合わせる。結んでいない回はそのまま返す。
 *   shift の教科・足す点のある match の教科：資料の平均点＋足す点、資料の標準偏差
 *   self の教科：外す（成績表・面談の平均点・偏差値をこの回の結果で出す）
 *   三教科・五教科：ふくまれる教科の足す点の合計があれば、資料の平均点＋その合計・資料の標準偏差（無ければ保存してある値のまま）
 *   足す点の無い match の教科：保存してある値のまま
 * 「模試の設定」で結ぶときと、読み込んだ回（前に結んで保存した回）の両方に使う。
 */
export function withPastRules<E extends { subjects: SubjectsLike; outside?: OutsideLike }>(exam: E): E {
  const p = pastExamById(exam.outside?.ref);
  if (!p || !exam.outside) return exam;
  const shift = pastShift(exam.outside, p);
  const mean = { ...exam.outside.mean };
  const sd = { ...exam.outside.sd };
  let changed = false;
  for (const k of Object.keys(p.questions) as SubjectKey[]) {
    const mode = pastSubjectMode(exam.subjects, p, shift, k);
    if (mode === 'self') {
      if (mean[k] != null || sd[k] != null) { delete mean[k]; delete sd[k]; changed = true; }
    } else if (mode === 'shift' || shift[k]) {
      const m = Math.round((p.mean[k] + (shift[k] ?? 0)) * 10) / 10;
      if (mean[k] !== m || sd[k] !== p.sd[k]) { mean[k] = m; sd[k] = p.sd[k]; changed = true; }
    }
  }
  // 三教科・五教科：ふくまれる教科に足す点があれば、資料の平均点＋その合計・資料の標準偏差
  for (const k of ['k3', 'k5'] as const) {
    const d = statShift(shift, k);
    if (!d) continue;
    const m = Math.round((p.mean[k] + d) * 10) / 10;
    if (mean[k] !== m || sd[k] !== p.sd[k]) { mean[k] = m; sd[k] = p.sd[k]; changed = true; }
  }
  return changed ? { ...exam, outside: { ...exam.outside, mean, sd } } : exam;
}
