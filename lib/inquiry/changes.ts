// 問合せ管理「変更の申請」のデータ定義・回数計算・入力の確かめ。
//
// HP から届いた申込（申込履歴の1行）に、キャンセル・回数計算・テキスト代などの変更を申請し、経理が処理する。
// 通常講座・OP関連申請スプレッドシートの「OP締切後申込」「講習会・OPキャンセル」「回数計算・他校舎受講」の
// 外部生の分の置き換え（内部生は Grow で申し込むので、今までどおりスプレッドシート）。
//   - 申込そのものは書き換えない。変更は別の行として持ち、もとの申込と並べて見せる
//   - 1つの申込で、終わっていない申請（申請中・差し戻し）は1件まで
//
// サーバ・ブラウザ・テストから読む。実行時の import は置かない。

export const CHANGE_KINDS = ['キャンセル', '回数計算', '金額の変更', '他校舎受講', '締切後の申込'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

/** 種類を選ぶボタンに添える説明。 */
export const KIND_HINT: Record<ChangeKind, string> = {
  キャンセル: '受講をやめる。教材費だけの請求もここ',
  回数計算: '途中からの参加・一部の日だけの参加',
  金額の変更: 'テキスト代・割引・二重申込など',
  他校舎受講: '申込と違う校舎で受ける',
  締切後の申込: '締切を過ぎた申込を受け付ける',
};

export const CHANGE_STATUSES = ['申請中', '差し戻し', '処理済み', '取り下げ'] as const;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];
/** 終わっていない申請。 */
export const isOpenStatus = (s: string) => s === '申請中' || s === '差し戻し';

export const BILLINGS = ['請求なし', '一部だけ請求'] as const;
export const CAMPUS_TO = ['日野校', '駅前校', '大野校', '日宇校', '県中', '北中コース', 'オンライン'] as const;

/** 回数計算のもと。金額はすべて税込（料金表・テキスト代の書き方に合わせる）。 */
export type CalcInput = { price: number; material: number; test: number; days: number; attend: number };

export type ChangeInput = {
  kind: ChangeKind;
  offeredOn: string;       // 申し出日 YYYY-MM-DD
  billing: string;         // キャンセルのとき
  amount: number | null;   // 変更後の請求額（税込）。null＝金額は変わらない
  calc: (CalcInput & { auto: number }) | null; // auto＝計算どおりの金額（amount を手で直したかが分かる）
  campusTo: string;
  reason: string;
};

export type InquiryChange = ChangeInput & {
  id: string;
  entryId: string;
  inquiryId: string;
  status: ChangeStatus;
  requestedBy: string;
  requestedAt: string;     // ISO
  keiriComment: string;
  handledBy: string;
  handledAt: string;
  version: number;
};

/** 申請の画面に出す申込（連絡先・経理の項目は入れない）。 */
export type ApplicationRow = {
  entryId: string;
  inquiryId: string;
  studentName: string;
  kana: string;
  grade: string;
  campus: string;
  courseName: string;
  course: string;
  appliedAt: string;
  billed: boolean;         // 経理が請求済みにしているか
};

// ---- 回数計算 -----------------------------------------------------------------

export type CalcResult = { amount: number; raw: number; rounded: number; base: number; fixed: number; formula: string };

const exTax = (v: number) => Math.round((v * 10) / 11);
export const yen = (n: number) => `${new Intl.NumberFormat('ja-JP').format(n)}円`;

/**
 * 回数計算（申請シートの決まり）：
 *   ｛（税抜価格 − 教材費 − テスト代）÷ テストを除く日数 × 参加日数｝＋ 教材費 ＋ テスト代 → 1,000円単位に切り上げ × 1.1
 * 入力は税込。小数の誤差で切り上げが1段ずれないよう、日数を掛けた整数のまま切り上げる。
 */
export function calcByDays(c: CalcInput): CalcResult | null {
  const { days, attend } = c;
  if (![c.price, c.material, c.test, days, attend].every(Number.isInteger)) return null;
  if (days < 1 || attend < 1 || attend > days || c.material < 0 || c.test < 0) return null;
  const price = exTax(c.price);
  const fixed = exTax(c.material) + exTax(c.test);
  const base = price - fixed;
  if (base <= 0) return null;
  const rounded = Math.ceil((base * attend + fixed * days) / (1000 * days)) * 1000;
  const amount = (rounded / 10) * 11;
  const n = (v: number) => new Intl.NumberFormat('ja-JP').format(v);
  const raw = Math.round((base * attend) / days + fixed);
  const parts = [exTax(c.material), exTax(c.test)].filter((v) => v > 0).map(n);
  const formula = `（${[n(price), ...parts].join('−')}）÷${days}×${attend}${parts.map((p) => `＋${p}`).join('')}＝${n(raw)} → ${n(rounded)}×1.1`;
  return { amount, raw, rounded, base, fixed, formula };
}

// ---- 入力の確かめ --------------------------------------------------------------

export type ChangeErrors = Partial<Record<'kind' | 'offeredOn' | 'billing' | 'amount' | 'price' | 'material' | 'test' | 'days' | 'attend' | 'campusTo' | 'reason', string>>;
export type ChangeValidation = { ok: true; value: ChangeInput } | { ok: false; errors: ChangeErrors };

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** 「1,650円」「１６５０」→ 1650。空は null、数として読めなければ NaN。 */
export function parseNum(v: unknown): number | null {
  if (v == null) return null;
  const s = String(v).normalize('NFKC').replace(/[\s,円¥]/g, '');
  if (!s) return null;
  return /^\d{1,7}$/.test(s) ? Number(s) : NaN;
}

/** 画面・API から届いた値を確かめて、種類に関係のない項目を落とす。エラーは項目ごとに返す（その欄の下に出す）。 */
export function validateChange(raw: unknown, todayIso: string): ChangeValidation {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const s = (k: string) => (b[k] == null ? '' : String(b[k]).trim());
  const errors: ChangeErrors = {};
  const kind = s('kind') as ChangeKind;
  if (!(CHANGE_KINDS as readonly string[]).includes(kind)) return { ok: false, errors: { kind: '申請の種類を選んでください。' } };

  const value: ChangeInput = { kind, offeredOn: s('offeredOn'), billing: '', amount: null, calc: null, campusTo: '', reason: s('reason') };
  if (!isDate(value.offeredOn)) errors.offeredOn = '申し出日を入れてください。';
  else if (value.offeredOn > todayIso) errors.offeredOn = '申し出日は今日までの日付にしてください。';
  if (!value.reason) errors.reason = '理由を書いてください。経理が請求を直すときに読みます。';
  else if (value.reason.length > 500) errors.reason = `理由は500字までです（いま${value.reason.length}字）。`;

  const amount = parseNum(b.amount);
  const needAmount = (msg: string) => {
    if (amount == null) errors.amount = msg;
    else if (Number.isNaN(amount)) errors.amount = '金額は数字で入れてください（例：1650）。';
    else value.amount = amount;
  };

  if (kind === 'キャンセル') {
    value.billing = s('billing');
    if (!(BILLINGS as readonly string[]).includes(value.billing)) errors.billing = '請求するかどうかを選んでください。';
    else if (value.billing === '請求なし') value.amount = 0;
    else {
      needAmount('請求する金額を入れてください（例：教材費 1650）。');
      if (value.amount === 0) errors.amount = '0円のときは「請求なし」を選んでください。';
    }
  } else if (kind === '回数計算') {
    const c = (b.calc && typeof b.calc === 'object' ? b.calc : {}) as Record<string, unknown>;
    const num = (k: keyof CalcInput, label: string, optional = false) => {
      const v = parseNum(c[k]);
      if (v == null) { if (!optional) errors[k] = `${label}を入れてください。`; return 0; }
      if (Number.isNaN(v)) { errors[k] = `${label}は数字で入れてください。`; return 0; }
      return v;
    };
    const calc: CalcInput = {
      price: num('price', '通常の料金'), material: num('material', '教材費', true), test: num('test', 'テスト代', true),
      days: num('days', '全部の日数'), attend: num('attend', '参加する日数'),
    };
    if (!errors.days && calc.days < 1) errors.days = '全部の日数は1以上にしてください。';
    if (!errors.attend && !errors.days) {
      if (calc.attend < 1) errors.attend = '参加する日数は1以上にしてください。';
      else if (calc.attend > calc.days) errors.attend = `参加する日数は${calc.days}日までにしてください。`;
    }
    if (!errors.price && !errors.material && !errors.test && exTax(calc.price) <= exTax(calc.material) + exTax(calc.test)) {
      errors.price = '通常の料金は、教材費とテスト代の合計より大きくしてください。';
    }
    const r = Object.keys(errors).some((k) => k !== 'reason' && k !== 'offeredOn') ? null : calcByDays(calc);
    if (r) {
      value.calc = { ...calc, auto: r.amount };
      if (amount == null) value.amount = r.amount;
      else needAmount('');
    }
  } else if (kind === '金額の変更') {
    needAmount('変更後の請求額を入れてください。請求しないときは0と入れます。');
  } else {
    if (kind === '他校舎受講') {
      value.campusTo = s('campusTo');
      if (!(CAMPUS_TO as readonly string[]).includes(value.campusTo)) errors.campusTo = '受ける校舎を選んでください。';
    }
    // 金額は変わるときだけ
    if (amount != null) needAmount('');
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

// ---- 状態の動かし方 --------------------------------------------------------------

export type ChangeAction = 'edit' | 'withdraw' | 'done' | 'return' | 'reopen';
/** 経理（管理部門）だけができる操作。 */
export const KEIRI_ACTIONS: readonly ChangeAction[] = ['done', 'return', 'reopen'];

/** その状態でできる操作か。できるなら次の状態を返す。 */
export function nextStatus(cur: ChangeStatus, action: ChangeAction): ChangeStatus | null {
  switch (action) {
    case 'edit': return isOpenStatus(cur) ? '申請中' : null;
    case 'withdraw': return isOpenStatus(cur) ? '取り下げ' : null;
    case 'done': return cur === '申請中' ? '処理済み' : null;
    case 'return': return cur === '申請中' ? '差し戻し' : null;
    case 'reopen': return cur === '処理済み' ? '申請中' : null;
    default: return null;
  }
}

// ---- 表示 -----------------------------------------------------------------------

/** 請求がどうなるかを一言で（一覧・経理の詳細）。 */
export function billingText(c: Pick<InquiryChange, 'kind' | 'billing' | 'amount'>): string {
  if (c.kind === 'キャンセル' && c.billing === '請求なし') return '請求なし';
  return c.amount == null ? '金額の変更なし' : `${yen(c.amount)}を請求`;
}

/** 種類ごとの補足（日数・校舎）。無ければ ''。 */
export function detailText(c: Pick<InquiryChange, 'kind' | 'calc' | 'campusTo'>): string {
  if (c.kind === '回数計算' && c.calc) return `${c.calc.days}日のうち${c.calc.attend}日参加`;
  if (c.kind === '他校舎受講') return `${c.campusTo}で受講`;
  return '';
}

/** 経理が「処理済み」にしたとき、経理状況も「請求不要」にしてよいか（請求なしのキャンセルで、まだ請求していないもの）。 */
export function makesSkip(c: Pick<InquiryChange, 'kind' | 'billing'>, keiriStatus: string): boolean {
  return c.kind === 'キャンセル' && c.billing === '請求なし' && (keiriStatus === '未請求' || keiriStatus === '差し戻し');
}

/** 申込ごとの、いま見せる申請（終わっていないもの。無ければいちばん新しい処理済み）。 */
export function changeByEntry(changes: InquiryChange[]): Map<string, InquiryChange> {
  const out = new Map<string, InquiryChange>();
  for (const c of [...changes].sort((a, b) => (a.requestedAt < b.requestedAt ? 1 : -1))) {
    if (c.status === '取り下げ') continue;
    const cur = out.get(c.entryId);
    if (!cur || (isOpenStatus(c.status) && !isOpenStatus(cur.status))) out.set(c.entryId, c);
  }
  return out;
}
