// 採用チャットのキャラクター「ショウ」が育つしくみ（2026-12-22 人事が決定：「姿が育つ＋人事が教える」）。
//   姿が育つ   … みんなの質問に答えた数（recruit_chat_answers の行数）で、ひよこ→わかどり→はばたき→翔 と姿が変わる。
//                答えの中身や決まりは変わらない（話し方も同じ）。絵は public/recruit-chat/widget.js の CHARACTER.avatars。
//   人事が教える … 資料に無くて答えられなかった質問を recruit_chat_lessons に残し、人事が /recruit-chat/teach で答えを教える。
//                教えた答えは、次の質問から指示（システムプロンプト）の【人事が教えたこと】に入る。
//                訪問者の話から自動では覚えない（まちがった条件を覚えないように、必ず人が確かめる）。
// 置き場は lib/recruitChat/store.ts（表は supabase/migrations/0012_recruit_chat.sql）。

/** 育ち方。from はその姿になる「答えた数」。★変えるときは、テスト（growth.test.ts）と人事ブログなどの説明も見直す。 */
export const LEVELS = [
  { level: 1, name: 'ひよこ', from: 0 },
  { level: 2, name: 'わかどり', from: 50 },
  { level: 3, name: 'はばたき', from: 200 },
  { level: 4, name: '翔（かける）', from: 500 },
] as const;

export type Growth = {
  level: number;
  name: string;
  answered: number;
  /** 次の姿になる数。いちばん上の姿なら null。 */
  next: number | null;
  /** 次の姿まであと何問か。いちばん上の姿なら 0。 */
  toNext: number;
};

export function growthOf(answered: number): Growth {
  const n = Number.isFinite(answered) && answered > 0 ? Math.floor(answered) : 0;
  let i = 0;
  while (i + 1 < LEVELS.length && n >= LEVELS[i + 1].from) i++;
  const cur = LEVELS[i];
  const nxt = LEVELS[i + 1];
  return { level: cur.level, name: cur.name, answered: n, next: nxt ? nxt.from : null, toNext: nxt ? nxt.from - n : 0 };
}

/**
 * 資料に無くて答えられなかったときの言い方。prompt.ts の「答え方の決まり」で、この言い方のまま使うよう指示している。
 * route.ts は、答えにこの言い方（か、近い言い方）が入っていたら、人事が教える質問として残す。
 */
export const UNKNOWN_PHRASE = 'その点は、わたしの資料にはまだありません';

export function isUnknownAnswer(answer: string): boolean {
  const a = (answer || '').replace(/\s+/g, '');
  return a.includes('資料にはまだありません') || /資料に(は)?(な|無)い(ため|ので|です|こと)/.test(a);
}

/** 指示に入れる、いまの姿（毎回変わるので、キャッシュの後ろに置く）。 */
export function growthNote(g: Growth): string {
  const path = LEVELS.map((l) => l.name).join('→');
  return `いまのあなたの姿：Lv.${g.level}「${g.name}」（これまでに答えた質問は${g.answered}件）。みなさんの質問の数で、${path}と育ちます。聞かれたときだけ話してよい。姿が変わっても、人柄・話し方・答え方の決まりは同じです。`;
}

export type Lesson = { question: string; answer: string };

/** 人事が教えた答えを、指示に入れる文にする。無ければ空文字。 */
export function lessonsText(lessons: Lesson[]): string {
  const rows = lessons
    .map((l) => ({ q: oneLine(l.question), a: (l.answer || '').trim() }))
    .filter((l) => l.q && l.a);
  if (!rows.length) return '';
  return [
    '【人事が教えたこと】',
    '前に答えられなかった質問に、採用担当（人事）が答えを教えてくれたものです。回答資料と同じように使ってかまいません。回答資料と食い違うときは、こちらが新しい情報です。答え方の決まりは、ここでも同じです。',
    ...rows.map((l) => `Q：${l.q}\nA：${l.a}`),
  ].join('\n\n');
}

function oneLine(s: string): string {
  return (s || '').replace(/\s+/g, ' ').trim();
}

/** 人事が教える画面の入力の上限。 */
export const LESSON_MAX = { question: 400, answer: 1500 } as const;
