// 週礼の表の「はじめの値」：アプリに移る前にスプレッドシートで書いていた週の表。
// RED個別の「【個別部門】月次チェック表」の週タブ（12/1・12/8）から、生徒数・予算・体験生・問合せ数・休会メモと、
// KKTS の項目・☑をそのまま写した（2026-12-07 に読み取り）。
//   ・その週の会議（開催日が前後3日以内）の表は、この値で始まる（☑も含めて）
//   ・それより後の会議では、アプリに保存した表が無いときの「前の週」として使う（増減の色と、次の週の初期値）
// アプリの表に保存した値があれば、いつもそちらが優先される（ここは保存されていない教室・項目にだけ効く）。
// ★週礼をアプリで回すようになったら、ここに週を足すことはない。古くなっても害はないが、要らなくなれば消してよい。
//
// ★画面・API・テストのどこからでも読めるよう、ここには import を置かない（型だけ）。

import type { Board, CampusEntry, KktsItem } from './weeklyBoard';

// 表の列の並び（lib/weeklyBoard.ts の WEEKLY_BOARD_DEPTS の RED個別 と同じ順）
const RED = ['西海大島教室', '大野教室', 'ネクスタ', '京町教室', '日野教室', '佐々教室', '広田教室'];
// 学年の行の並び（スプレッドシートと同じ、高3 → 小2）
const GRADES = ['高3', '高2', '高1', '中3', '中2', '中1', '小6', '小5', '小4', '小3', '小2'];

type SheetWeek = {
  day: string; // 会議の日（YYYY-MM-DD）
  budget: number[];
  grades: number[][]; // GRADES の順、各行は RED の順
  trial: number[];
  inquiries: (number | null)[];
  memo: string[];
  items: Omit<KktsItem, 'id'>[]; // 今週の確認項目
  checks: boolean[][]; // items の順、各行は RED の順
  nextItems: Omit<KktsItem, 'id'>[]; // 来週の確認項目
};

const KKTS_1208: Omit<KktsItem, 'id'>[] = [
  { target: '中学生', group: '③小～中2冬期講習提案', item: '■再提案' },
  { target: '中学生', group: '①成果共有', item: '■UP/DOWN TEL' },
  { target: '中学生', group: '①成果共有', item: '■テスト④入力' },
  { target: '中学生', group: '①成果共有', item: '■UP生にGoogle MAP口コミを依頼する' },
  { target: '中学生', group: '①成果共有', item: '■大幅UP生にHPコメント・写真の掲載依頼をする' },
  { target: '高校生', group: '①冬期講習提案', item: '■再提案' },
  { target: '募集', group: '①掲示物', item: '■点数UP掲示' },
  { target: '募集', group: '①掲示物', item: '■窓掲示' },
  { target: '募集', group: '①掲示物', item: '■ポスター掲示' },
];

const MEMO = ['', '', '※休会\n福田\n諸橋', '※休会\n清水・横石・朝長\n（不登校）', '', '', '※休会\n山口\n中沼'];

const WEEKS: Record<string, SheetWeek[]> = {
  RED個別: [
    {
      // 12/1 のタブ（11/29～12/5 の確認）
      day: '2026-12-01',
      budget: [46, 35, 41, 59, 47, 29, 80],
      grades: [
        [0, 1, 0, 0, 0, 0, 1],
        [0, 0, 0, 5, 0, 1, 2],
        [0, 1, 0, 1, 1, 2, 4],
        [17, 19, 20, 21, 13, 11, 39],
        [11, 6, 2, 12, 14, 2, 15],
        [8, 2, 9, 12, 2, 6, 9],
        [2, 2, 1, 6, 6, 1, 2],
        [3, 0, 1, 3, 3, 2, 2],
        [2, 0, 2, 3, 1, 0, 1],
        [1, 1, 1, 1, 1, 0, 2],
        [0, 0, 0, 0, 0, 0, 0],
      ],
      trial: [4, 0, 2, 3, 0, 1, 0],
      inquiries: [null, null, 1, null, 1, 1, null],
      memo: MEMO,
      items: [
        { target: '中学生', group: '③小～中2冬期講習提案', item: '■再提案' },
        { target: '中学生', group: '①成果共有', item: '■UP/DOWN TEL' },
        { target: '中学生', group: '①成果共有', item: '■UP生にGoogle MAP口コミを依頼する' },
        { target: '中学生', group: '①成果共有', item: '■大幅UP生にHPコメント・写真の掲載依頼をする' },
        { target: '中学生', group: '①成果共有', item: '■ＪＣＳ入力完了' },
        { target: '小学生', group: '', item: '中学生コース案内' },
        { target: '高校生', group: '①冬期講習提案', item: '■再提案' },
        { target: '募集', group: '①掲示物', item: '■点数UP掲示' },
        { target: '募集', group: '①掲示物', item: '■窓掲示' },
        { target: '募集', group: '①掲示物', item: '■ポスター掲示' },
      ],
      checks: [
        [true, false, false, false, false, false, true],
        [false, false, false, false, false, true, false],
        [false, false, false, false, false, true, false],
        [false, false, false, false, false, true, false],
        [false, false, false, false, false, false, false],
        [false, false, false, false, false, false, false],
        [true, false, true, false, false, false, true],
        [false, true, false, false, true, false, false],
        [false, false, false, false, false, false, false],
        [false, false, false, false, false, false, false],
      ],
      nextItems: KKTS_1208,
    },
    {
      // 12/8 のタブ（12/6～12/12 の確認）。左の表の「対象」の欄が1行ずれていたので、右の表（同じ項目）の対象・項目を使った
      day: '2026-12-08',
      budget: [48, 35, 41, 59, 47, 29, 80],
      grades: [
        [0, 1, 0, 0, 0, 0, 1],
        [0, 0, 0, 5, 0, 1, 2],
        [0, 1, 0, 1, 1, 2, 4],
        [18, 19, 20, 21, 13, 11, 39],
        [11, 6, 2, 12, 14, 2, 15],
        [8, 2, 9, 12, 2, 6, 9],
        [3, 2, 1, 6, 6, 1, 2],
        [3, 0, 1, 3, 3, 2, 2],
        [2, 0, 2, 3, 1, 0, 1],
        [1, 1, 1, 1, 1, 0, 2],
        [0, 0, 0, 0, 0, 0, 0],
      ],
      trial: [2, 1, 2, 3, 0, 1, 0],
      inquiries: [4, 4, 1, null, 1, 1, null],
      memo: MEMO,
      items: KKTS_1208,
      checks: [
        [false, true, false, false, false, false, false],
        [false, true, false, false, false, false, false],
        [false, true, false, false, false, false, false],
        [false, false, false, false, false, false, false],
        [false, false, false, false, false, false, false],
        [false, true, false, false, false, false, false],
        [false, true, false, false, false, false, false],
        [false, true, false, false, false, false, false],
        [false, false, false, false, false, false, false],
      ],
      nextItems: KKTS_1208,
    },
  ],
};

// 項目IDは週と並びから決める（読み込むたびに同じIDになるよう、乱数を使わない）
function toBoard(w: SheetWeek): Board {
  const tag = w.day.slice(5).replace('-', '');
  const items: KktsItem[] = w.items.map((it, i) => ({ id: `s${tag}t${i}`, ...it }));
  const nextItems: KktsItem[] = w.nextItems.map((it, i) => ({ id: `s${tag}n${i}`, ...it }));
  const campuses: Record<string, CampusEntry> = {};
  RED.forEach((c, k) => {
    const grades: Record<string, string> = {};
    GRADES.forEach((g, r) => {
      grades[g] = String(w.grades[r][k]);
    });
    const checks: Record<string, boolean> = {};
    items.forEach((it, r) => {
      if (w.checks[r]?.[k]) checks[it.id] = true;
    });
    const inq = w.inquiries[k];
    campuses[c] = {
      grades,
      budget: String(w.budget[k]),
      trial: String(w.trial[k]),
      inquiries: inq === null || inq === undefined ? '' : String(inq),
      memo: w.memo[k] ?? '',
      checks,
    };
  });
  return { shared: { thisWeek: items, nextWeek: nextItems }, campuses };
}

/** スプレッドシートから写した週の表（古い順）。 */
export function seedWeeks(dept: string): { day: string; board: Board }[] {
  return (WEEKS[dept.trim()] ?? []).map((w) => ({ day: w.day, board: toBoard(w) }));
}
