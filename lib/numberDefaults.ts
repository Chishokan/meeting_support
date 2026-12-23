// 数値報告（月次）の「生徒数（月末）」に、週礼の表の人数をはじめから入れておくための決まり。
//   人数は、部門会議（週礼）の事前共有に付く「週礼の表」（lib/weeklyBoard.ts）から、対象月の月末までで
//   いちばん新しい会議の分を教室ごとに取る（app/api/numbers/students）。入れるのは月末の学年別と合計だけ。
//   ・人が直した人数は、対象月を切り替えても上書きしない
//   ・教室を切り替えたら、前の教室の人数は残さず、その教室の人数に入れ替える
//   ・講習期の「講習会後の生徒数」には入れない（講習の途中で登録すると、講習前の人数が講習後として残るため）
//
// ★画面・API・テストのどこからでも読めるよう、ここには import を置かない（型と計算だけ）。
//   キーは lib/numberReports.ts の MONTHLY_FIELDS（students.end と、その内訳 studentsByGrade）と対になっている。

type Values = Record<string, string>;

const TOTAL_KEY = 'students.end';
const GRADE_PREFIX = 'studentsByGrade.';

const isStudentKey = (k: string) => k === TOTAL_KEY || k.startsWith(GRADE_PREFIX);

/** 「2026年12月分」→ その月の末日「2026-12-31」。読めなければ空。 */
export function monthEnd(period: string): string {
  const m = period.match(/^(\d{4})年(\d{1,2})月分$/);
  if (!m || +m[2] < 1 || +m[2] > 12) return '';
  return new Date(Date.UTC(+m[1], +m[2], 0)).toISOString().slice(0, 10);
}

/** 週礼の表の人数を、数値報告の入力値の形にする（0名の学年は空欄のまま）。 */
export function studentValues(d: { grades: Values; total: number }): Values {
  const out: Values = { [TOTAL_KEY]: String(d.total) };
  for (const [g, n] of Object.entries(d.grades)) if (Number(n) > 0) out[GRADE_PREFIX + g] = n;
  return out;
}

/** 入力値のうち、生徒数（月末）の合計と学年別が want と同じか（空欄と未入力は同じとみなす）。 */
export function sameStudents(values: Values, want: Values): boolean {
  const keys = new Set([...Object.keys(values), ...Object.keys(want)].filter(isStudentKey));
  return [...keys].every((k) => (values[k] ?? '').trim() === (want[k] ?? ''));
}

/** 生徒数（月末）だけを want に入れ替える（ほかの項目はそのまま）。 */
export function putStudents(values: Values, want: Values): Values {
  return { ...Object.fromEntries(Object.entries(values).filter(([k]) => !isStudentKey(k))), ...want };
}

/**
 * 教室・対象月を選んだあとの入力値を決める。
 *   want  … その教室の週礼の人数（無ければ空）
 *   auto  … 直前に自動で入れた人数（まだ入れていなければ空）
 *   moved … 別の教室から切り替えたか
 * 人が入れた人数（空でも、自動で入れたままでもない）は、教室を切り替えたとき以外は残す。
 */
export function nextStudents(values: Values, want: Values, auto: Values, moved: boolean): Values {
  const untouched = sameStudents(values, {}) || sameStudents(values, auto);
  return (untouched || moved) && !sameStudents(values, want) ? putStudents(values, want) : values;
}
