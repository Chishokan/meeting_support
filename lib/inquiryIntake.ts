// HP（WordPress）の問い合わせフォームから台帳へ直接取り込むための変換。
//
// これまでは「フォーム → 通知メール → Apps Script がメールを読んで旧シートへ転記」だったが、
// フォームの送信先（Webhook）にこのアプリの /api/inquiry-board/intake を指定すれば、
// メールを介さず台帳に1件登録される（受け口は app/api/inquiry-board/intake/route.ts）。
//
// このファイルは「フォームの項目 → 台帳の項目」の対応と、校舎・学年・受講期の読み替え、
// 同じ人からの再送信の扱い（新規にせず備考へ追記）を持つ。フォームの項目名を変えたら FIELD_ALIASES を直す。

import {
  BOARD_CAMPUSES, UNASSIGNED_CAMPUS, emptyInput, normalizeGrade, normalizePhone,
  type InquiryInput, type InquiryRecord,
} from './inquiryRecords';
import { fillGuardian } from './inquiry/entries';

// ---- フォーム項目の読み取り ----------------------------------------------------

/** フォームから来る値。CF7 の Webhook プラグインは項目名＝キーの JSON か form-urlencoded で送る。 */
export type IntakePayload = Record<string, unknown>;

export type IntakeFields = {
  studentName: string;
  kana: string;
  guardianName: string;
  guardianKana: string;
  postal: string;
  address: string;
  phone: string;
  email: string;
  school: string;
  grade: string;
  course: string;   // 希望コース（模試・講習会・体験 など）
  campus: string;   // 受講校舎（希望校舎）。「オンライン」を含めばオンライン、「県中」「県立中」を含めば県中
  referrer: string; // 紹介者
  consult: string;  // 相談事項
  message: string;  // お問い合わせ内容
  submissionId: string; // フォーム側の送信ID（あれば二重登録防止に使う）
  formName: string; // どのフォームから来たか（資料請求・テスト対策 など）。Webhook URL の ?form= で渡す
  extras: string;   // 上のどれにも当てはまらなかった項目（受験希望日 など）。「項目名:値 ／ …」の形で備考に残す
};
type AliasKey = Exclude<keyof IntakeFields, 'extras'>;

/**
 * 項目名の候補。左から順に探し、最初に値があるものを使う。
 * 通知メールの項目名（お子様名 …）と、Contact Form 7 で付けやすい英語名の両方を受け付ける。
 * ★WordPress 側でフォームの項目名を変えたらここに足す。
 */
export const FIELD_ALIASES: Record<AliasKey, string[]> = {
  // 実際の CF7 フォーム（例：「●中学生向け定期テスト対策」）のタグは
  //   your-name（お子様名）/ your-parent（保護者名）/ your-school / your-class（学年）/ your-tel / your-email / your-message
  studentName: ['student_name', 'お子様名', 'お子さま名', '生徒氏名', '生徒名', 'your-name', 'name'],
  kana: ['student_kana', 'ふりがな', 'フリガナ', 'お子様名ふりがな', 'your-kana', 'your-furigana', 'kana'],
  guardianName: ['guardian_name', '保護者名', '保護者氏名', 'your-parent', 'parent', 'parent_name'],
  guardianKana: ['guardian_kana', '保護者名ふりがな', '保護者ふりがな', 'your-parent-kana', 'parent_kana'],
  postal: ['postal', 'zip', '郵便番号', 'your-zip', 'your-postal'],
  address: ['address', '住所', 'your-address'],
  phone: ['phone', 'tel', '電話番号', 'your-tel', 'your-phone'],
  email: ['email', 'メールアドレス', 'your-email', 'mail'],
  school: ['school', '学校名', '学校', 'your-school'],
  grade: ['grade', '学年', 'your-grade', 'your-class', 'class'],
  // 講座ごとのフォームには希望コースの項目が無いことが多い。その場合はフォームに
  // [hidden your-course "定期テスト対策"] を置くか、Webhook が送る _post_title（フォームを置いたページ名）を使う
  course: ['course', '希望コース', 'コース', '希望講座', 'your-course'],
  campus: ['campus', '受講校舎', '希望校舎', '校舎', 'your-campus', 'your-school-campus'],
  referrer: ['referrer', '紹介者', 'ご紹介者', '紹介者名', 'your-referrer'],
  consult: ['consult', '相談事項', 'ご相談事項', 'your-consult'],
  message: ['message', 'お問い合わせ内容', 'お問合せ内容', 'お問い合わせ', 'your-message', 'content'],
  submissionId: ['submission_id', 'submissionId', 'id', 'entry_id', 'form_id_entry', '受付ID'],
  // CF7 to Webhook はフォーム名を送らないので、Webhook URL に &form=資料請求 のように付ける
  // （Special Mail Tags に [_post_title] を入れた場合はページ名を使う）
  formName: ['form', 'form_name', 'フォーム名', 'form_title', '_form_title', '_contact_form_title', '_post_title'],
};

function text(v: unknown): string {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(text).filter(Boolean).join('、');
  if (typeof v === 'object') return '';
  return String(v).trim();
}

/** キーの表記ゆれ（大小・空白・ハイフン/アンダースコア）を吸収して引く。 */
function normKey(k: string): string {
  return k.toLowerCase().replace(/[\s　_\-]/g, '');
}

/**
 * 項目名が候補（FIELD_ALIASES）に無いときの当て方。キーに含まれる言葉で判断する。
 * フォームごとにタグ名が違い（your-kana / your-furigana / student-kana2 …）、候補に無い名前だと
 * ふりがな・学年が空のまま登録されていたため。上から順に見て、先に当たった項目に割り当てる。
 * （キーは normKey 済み＝小文字・空白/ハイフン/アンダースコア無しで比べる）
 */
const FUZZY_RULES: { key: AliasKey; any: RegExp; not?: RegExp }[] = [
  { key: 'guardianKana', any: /(kana|furigana|hurigana|ふりがな|フリガナ|よみ|yomi|ruby)/, not: undefined },
  { key: 'kana', any: /(kana|furigana|hurigana|ふりがな|フリガナ|よみ|yomi|ruby)/, not: /(parent|guardian|hogosha|保護者)/ },
  { key: 'guardianName', any: /(parent|guardian|hogosha|保護者)/, not: /(kana|furigana|hurigana|ふりがな|フリガナ|mail|tel|phone|電話)/ },
  { key: 'studentName', any: /(name|氏名|名前|お子様|お子さま|生徒|student|seito)/, not: /(kana|furigana|ふりがな|フリガナ|parent|guardian|保護者|school|学校|campus|校舎|form|user|company|会社)/ },
  { key: 'grade', any: /(grade|gakunen|学年|class|gakusei)/ },
  { key: 'school', any: /(school|学校|gakkou|gakko)/, not: /(campus|校舎)/ },
  { key: 'campus', any: /(campus|校舎|kousha|kosha)/ },
  { key: 'phone', any: /(tel|phone|電話|denwa)/ },
  { key: 'email', any: /(mail|メール)/ },
  { key: 'postal', any: /(zip|postal|郵便|yubin)/ },
  { key: 'address', any: /(address|住所|jusho|jyusho)/ },
  { key: 'course', any: /(course|コース|講座|kouza)/ },
  { key: 'referrer', any: /(referr|紹介|shokai)/ },
  { key: 'message', any: /(message|内容|お問い合わせ|問合せ|備考|comment|naiyou|naiyo)/ },
];
// 保護者ふりがなの規則だけは「保護者」を含むことが条件（上の not と逆）
const GUARDIAN_WORD = /(parent|guardian|hogosha|保護者)/;

// 備考に残す対象から外すキー（技術的なもの・同意チェック・既に別の形で使うもの）
const EXTRA_SKIP = /^(token|form|formname|formtitle|submissionid|id|entryid|formidentry|wpcf7.*|_.*|.*consent.*|.*acceptance.*|.*recaptcha.*|.*honeypot.*|yourconsent|privacy|同意.*|個人情報.*)$/;

/**
 * 名前だけでは中身が決められない項目。値が学年・校舎として読めるときだけ、空のままの欄に使う。
 * （おはよう勉強会・模試などのフォームは、学年が your-select、受講校舎が your-chishokan で届く）
 * 申込履歴の備考にも要るので、読み取っても備考からは外さない。
 */
const BY_VALUE: { key: 'grade' | 'campus'; name: string; ok: (v: string) => boolean }[] = [
  { key: 'grade', name: 'your-select', ok: (v) => /^[小中高][１-６]$/.test(matchGrade(v)) },
  { key: 'campus', name: 'your-chishokan', ok: (v) => !!matchCampus(v) },
];

export function readFields(payload: IntakePayload): IntakeFields {
  const lookup = new Map<string, { raw: string; v: unknown }>();
  for (const [k, v] of Object.entries(payload)) {
    const nk = normKey(k);
    if (!lookup.has(nk)) lookup.set(nk, { raw: k, v });
  }
  const used = new Set<string>();
  const pick = (aliases: string[]) => {
    for (const a of aliases) {
      const nk = normKey(a);
      const v = text(lookup.get(nk)?.v);
      if (v) { used.add(nk); return v; }
    }
    return '';
  };
  const out = { extras: '' } as IntakeFields;
  for (const key of Object.keys(FIELD_ALIASES) as AliasKey[]) out[key] = pick(FIELD_ALIASES[key]);

  // 候補に無い名前の項目を、キーに含まれる言葉で当てる（空のままの項目だけ）
  for (const rule of FUZZY_RULES) {
    if (out[rule.key]) continue;
    for (const [nk, { v }] of lookup) {
      if (used.has(nk) || !rule.any.test(nk)) continue;
      if (rule.not && rule.not.test(nk)) continue;
      if (rule.key === 'guardianKana' && !GUARDIAN_WORD.test(nk)) continue;
      const val = text(v);
      if (!val) continue;
      out[rule.key] = val;
      used.add(nk);
      break;
    }
  }

  for (const rule of BY_VALUE) {
    const val = text(lookup.get(normKey(rule.name))?.v);
    if (!out[rule.key] && rule.ok(val)) out[rule.key] = val;
  }

  // どれにも当たらなかった項目は捨てずに備考へ（受験希望日・希望日時 など。フォームの項目名もここで分かる）
  const extras: string[] = [];
  for (const [nk, { raw, v }] of lookup) {
    if (used.has(nk) || EXTRA_SKIP.test(nk)) continue;
    const val = text(v);
    if (!val) continue;
    extras.push(`${raw}:${val.length > 200 ? val.slice(0, 200) + '…' : val}`);
    if (extras.length >= 12) break;
  }
  out.extras = extras.join(' ／ ');
  out.phone = normalizePhone(out.phone);
  return out;
}

// ---- 読み替え ------------------------------------------------------------------

/**
 * 受講校舎の文言 → 台帳の校舎。「佐世保駅前校」→「駅前校」など部分一致で寄せる。
 * 分からなければ '' を返し、呼び出し側が「未分類」に入れて備考に【校舎不明】と書く。
 */
export function matchCampus(raw: string): string {
  const s = (raw || '').replace(/[\s　]/g, '');
  if (!s) return '';
  if (s.includes('日野')) return '日野校';
  if (s.includes('駅前')) return '駅前校';
  if (s.includes('大野')) return '大野校';
  if (s.includes('日宇')) return '日宇校';
  if (s.includes('オンライン')) return 'オンライン';
  if (s.includes('県中') || s.includes('県立中')) return '県中';
  for (const c of BOARD_CAMPUSES) if (s.includes(c)) return c;
  return '';
}

/** 「中学3年生」「小学6年生」「高校1年生」「中3」→ 台帳の学年（小１〜高３）。読めなければそのまま。 */
export function matchGrade(raw: string): string {
  const s = (raw || '').replace(/[\s　]/g, '');
  const m = /^(小学|中学|高校|小|中|高)(?:校)?([0-9０-９])(?:年生?|年)?$/.exec(s);
  if (m) {
    const head = m[1].charAt(0);
    return normalizeGrade(`${head}${m[2]}`);
  }
  return normalizeGrade(s);
}

/** 希望コースの文言 → 受講期。 */
export function matchTerm(course: string): string {
  const s = course || '';
  if (!s) return '';
  if (s.includes('模試')) return '模試';
  if (/講習|夏期|冬期|春期|秋期/.test(s)) return '講習会';
  if (/体験|イベント|説明会|合宿|セミナー/.test(s)) return 'その他イベント';
  return '通常';
}

/** 通知メールの定型文（個人情報保護方針・フッター）を落とす。 */
export function stripFormBoilerplate(s: string): string {
  let t = (s || '').replace(/\r\n?/g, '\n');
  for (const cut of ['個人情報保護方針：', '個人情報保護方針:', '-- このメールは', '--　このメールは']) {
    const at = t.indexOf(cut);
    if (at !== -1) t = t.slice(0, at);
  }
  return t.trim();
}

function digits(s: string): string {
  return (s || '').replace(/[^0-9]/g, '');
}

// 電話番号の整え方（全角→半角・落ちた先頭の 0 を補う）は画面の入力と同じ。lib/inquiryRecords.ts の normalizePhone。

function nameKey(s: string): string {
  return (s || '').replace(/[\s　]/g, '');
}

// ---- 台帳への当てはめ ------------------------------------------------------------

export type IntakeDecision =
  | { action: 'create'; input: InquiryInput }
  | { action: 'append'; target: InquiryRecord; input: InquiryInput; chunk: string }
  | { action: 'skip'; reason: 'duplicate_submission' | 'already_noted' | 'empty' };

/**
 * 備考に書く1行。「[9/18 14:05 HPフォーム:資料請求] 希望コース:… ／ 相談事項:… ／ 内容:…」
 * 時刻とフォーム名を入れるので、同じ人が別のフォームや別の時間に送った分はそれぞれ残る。
 */
export function buildNoteChunk(f: IntakeFields, todayIso: string, timeHm = ''): string {
  const [, m, d] = todayIso.split('-').map(Number);
  const head = `${m}/${d}${timeHm ? ` ${timeHm}` : ''} HPフォーム${f.formName ? `:${f.formName}` : ''}`;
  const parts = [
    f.course ? `希望コース:${f.course}` : '',
    f.consult ? `相談事項:${stripFormBoilerplate(f.consult)}` : '',
    f.message ? `内容:${stripFormBoilerplate(f.message)}` : '',
    f.extras, // 当てはまる欄が無かった項目（受験希望日 など）
  ].filter(Boolean);
  return `[${head}] ${parts.join(' ／ ') || '（本文なし）'}`;
}

/**
 * フォームの内容を、新規登録にするか既存の行への追記にするか決める。
 *
 * - 送信ID が既に台帳にあれば skip（WordPress 側の再送・二重送信）
 * - 同じ校舎に同じ氏名の行（氏名が無ければ同じ電話番号の行）があれば、その行の備考の先頭に追記する
 *   （資料請求のあとテスト対策に申し込む、のように同じ人から何度来ても、送信ごとに1行ずつ積み上がる。
 *     同じ分・同じフォーム・同じ内容の行が既にあるときだけ、二重送信とみなして skip）
 *   （旧メール転記の「既存行のため備考に追記（他列は変更なし）」と同じ扱い。
 *     見送り済みでも新規行にはせず追記する。担当者が結果を見直せばよい）
 * - 高校生は小中等部の対象外だが、捨てずに「その他」に入れて備考に【高校生】と書く
 * - 校舎が読めなければ「未分類」に入れて備考に【校舎不明】と書く（担当者が校舎を振り分ける）
 */
export function decideIntake(f: IntakeFields, existing: InquiryRecord[], todayIso: string, timeHm = ''): IntakeDecision {
  if (!f.studentName && !f.guardianName && !f.phone && !f.email) return { action: 'skip', reason: 'empty' };
  if (f.submissionId && existing.some((r) => r.intakeId && r.intakeId === f.submissionId)) {
    return { action: 'skip', reason: 'duplicate_submission' };
  }

  const grade = matchGrade(f.grade);
  const isHighSchool = grade.startsWith('高');
  let campus = matchCampus(f.campus);
  const markers: string[] = [];
  if (isHighSchool) markers.push('【高校生】高等部へ引き継ぎ');
  if (!campus) {
    markers.push(f.campus ? `【校舎不明】受講校舎の入力:${f.campus}` : '【校舎不明】受講校舎の入力なし');
    campus = UNASSIGNED_CAMPUS;
  }

  const chunk = buildNoteChunk(f, todayIso, timeHm);
  const key = nameKey(f.studentName);
  const tel = digits(f.phone);
  const samePhone = (r: InquiryRecord) => tel.length >= 10 && digits(r.phone) === tel;
  // 氏名があれば氏名で探す。電話番号だけで寄せると兄弟（同じ番号）の行に追記してしまうので、
  // 電話番号で探すのは氏名が無いときだけ。
  // 同じ氏名は校舎が違っても同一人物として扱う（校舎の選び直し・未分類からの振り分け・別校舎で登録済み等）。
  // 同じ校舎 → 電話番号も一致 → 氏名一致が1件だけ、の順で決める。
  let target: InquiryRecord | undefined;
  if (key) {
    const byName = existing.filter((r) => nameKey(r.studentName) === key);
    target = byName.find((r) => r.campus === campus) ?? byName.find(samePhone) ?? (byName.length === 1 ? byName[0] : undefined);
    if (target && target.campus !== campus && campus !== UNASSIGNED_CAMPUS) {
      markers.push(`【校舎違い】フォームの受講校舎:${campus}（台帳は ${target.campus}）`);
    }
  } else {
    target = existing.find((r) => r.campus === campus && samePhone(r));
  }

  if (target) {
    if (target.note.includes(chunk)) return { action: 'skip', reason: 'already_noted' };
    const input: InquiryInput = {
      ...emptyInput(target.campus),
      ...pickInput(target),
      // 空欄だった項目だけ埋める（担当者が直した値は上書きしない）
      kana: target.kana || f.kana,
      guardianName: fillGuardian(target.guardianName, f.guardianName, f.guardianKana),
      postal: target.postal || f.postal,
      address: target.address || f.address,
      phone: target.phone || f.phone,
      email: target.email || f.email,
      school: target.school || f.school,
      grade: target.grade || grade,
      referrer: target.referrer || f.referrer,
      // 【校舎不明】などの印は、既に同じものが書いてあれば重ねない
      note: [chunk, ...markers.filter((mk) => !target.note.includes(mk)), target.note].filter(Boolean).join('\n'),
    };
    return { action: 'append', target, input, chunk };
  }

  const input: InquiryInput = {
    ...emptyInput(campus),
    date: todayIso,
    studentName: f.studentName,
    kana: f.kana,
    school: f.school,
    grade,
    phone: f.phone,
    source: 'HP',
    referrer: f.referrer,
    term: matchTerm(f.course || f.formName),
    note: [chunk, ...markers].join('\n'),
    guardianName: fillGuardian('', f.guardianName, f.guardianKana),
    postal: f.postal,
    address: f.address,
    email: f.email,
    intakeId: f.submissionId,
  };
  return { action: 'create', input };
}

/** 台帳の行から、フォームで扱う項目（入力値）だけを取り出す。 */
function pickInput(r: InquiryRecord): InquiryInput {
  const out = emptyInput(r.campus);
  for (const k of Object.keys(out) as (keyof InquiryInput)[]) {
    if (k === 'no') continue;
    (out as Record<string, unknown>)[k] = r[k];
  }
  out.no = r.no;
  return out;
}
