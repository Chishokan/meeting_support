// 数値報告（月次）の「生徒数」の「月末」と「目標」に、週礼の表の人数と予算をはじめから入れておくための決まり。
//   どちらも、部門会議（週礼）の事前共有に付く「週礼の表」（lib/weeklyBoard.ts）から、対象月の月末までで
//   いちばん新しい会議の分を教室ごとに取る（app/api/numbers/students）。
//     月末（学年別と合計）… 表の人数 ／ 目標 … 表の予算（目標の生徒数）
//   ・人が直した数字は、対象月を切り替えても上書きしない（月末と目標は別々に見る。片方を直しても、もう片方は入れ替わる）
//   ・教室を切り替えたら、前の教室の数字は残さず、その教室の数字に入れ替える
//   ・講習期の「講習会後の生徒数」には入れない（講習の途中で登録すると、講習前の人数が講習後として残るため）
//
// ★画面・API・テストのどこからでも読めるよう、ここには import を置かない（型と計算だけ）。
//   キーは lib/numberReports.ts の MONTHLY_FIELDS（students.end・students.target と、内訳 studentsByGrade）と対になっている。

type Values = Record<string, string>;
type KeyTest = (k: string) => boolean;

const TOTAL_KEY = 'students.end';
const GRADE_PREFIX = 'studentsByGrade.';
const TARGET_KEY = 'students.target';

const isEnd: KeyTest = (k) => k === TOTAL_KEY || k.startsWith(GRADE_PREFIX);
const isTarget: KeyTest = (k) => k === TARGET_KEY;

/** 「2026年12月分」→ その月の末日「2026-12-31」。読めなければ空。 */
export function monthEnd(period: string): string {
  const m = period.match(/^(\d{4})年(\d{1,2})月分$/);
  if (!m || +m[2] < 1 || +m[2] > 12) return '';
  return new Date(Date.UTC(+m[1], +m[2], 0)).toISOString().slice(0, 10);
}

/** 週礼の表の人数と予算を、数値報告の入力値の形にする（0名の学年と、予算の無い表の目標は空欄のまま）。 */
export function studentValues(d: { grades: Values; total: number; budget: string }): Values {
  const out: Values = { [TOTAL_KEY]: String(d.total) };
  for (const [g, n] of Object.entries(d.grades)) if (Number(n) > 0) out[GRADE_PREFIX + g] = n;
  if (Number(d.budget) > 0) out[TARGET_KEY] = d.budget;
  return out;
}

function same(values: Values, want: Values, mine: KeyTest): boolean {
  const keys = new Set([...Object.keys(values), ...Object.keys(want)].filter(mine));
  return [...keys].every((k) => (values[k] ?? '').trim() === (want[k] ?? ''));
}

function put(values: Values, want: Values, mine: KeyTest): Values {
  const pick = (v: Values, keep: KeyTest) => Object.fromEntries(Object.entries(v).filter(([k]) => keep(k)));
  return { ...pick(values, (k) => !mine(k)), ...pick(want, mine) };
}

// 週礼の表が持っている欄（予算の無い表なら、目標には触らない）。
const offered = (want: Values): KeyTest => (k) => isEnd(k) || (TARGET_KEY in want && isTarget(k));

/** 入力値の生徒数が、週礼の表の数字 want と同じか（空欄と未入力は同じとみなす）。 */
export function sameStudents(values: Values, want: Values): boolean {
  return same(values, want, offered(want));
}

/** 生徒数を週礼の表の数字 want に入れ替える（ほかの項目はそのまま）。 */
export function putStudents(values: Values, want: Values): Values {
  return put(values, want, offered(want));
}

/**
 * 教室・対象月を選んだあとの入力値を決める。
 *   want  … その教室の週礼の数字（無ければ空）
 *   auto  … 直前に自動で入れた数字（まだ入れていなければ空）
 *   moved … 別の教室から切り替えたか
 * 人が入れた数字（空でも、自動で入れたままでもない）は、教室を切り替えたとき以外は残す。
 */
export function nextStudents(values: Values, want: Values, auto: Values, moved: boolean): Values {
  let out = values;
  for (const mine of [isEnd, isTarget]) {
    const untouched = same(values, {}, mine) || same(values, auto, mine);
    if ((untouched || moved) && !same(values, want, mine)) out = put(out, want, mine);
  }
  return out;
}
