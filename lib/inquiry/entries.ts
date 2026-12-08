// 問合せ管理の「申込履歴」と経理画面（/inquiry-board/keiri）のデータ定義。
//
// 申込履歴は 1申込1行。問合せID で台帳（lib/inquiryRecords.ts）の行につなぐ。
// HP の申込フォームから届いた申込を、経理担当が月ごとに確認し、grow へ入力したかを「経理状況」で持つ
// （CRM の請求管理の置き換え）。
//
// ★列を増やすときは、ここの InquiryEntry / ENTRY_FIELDS と
//   apps_script/Code.gs の INQUIRY_ENTRY_HEADERS を必ず合わせる（順番も同じにする）。
//
// このファイルはサーバ・ブラウザ・テスト（npm test）から読む。実行時の import は置かない（型だけ）。

import type { InquiryRecord } from '../inquiryRecords';

// ---- 選択肢 -----------------------------------------------------------------

/** 種別。体験は請求が出ないので経理画面には出さない。 */
export const ENTRY_KINDS = ['体験', '模試', '講習会', 'その他イベント', '入塾'] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

/** 経理画面に出す種別（請求が発生するもの）。 */
export const BILLABLE_KINDS: readonly string[] = ['模試', '講習会', 'その他イベント', '入塾'];

/** 経理状況。言葉は CRM の請求管理にそろえた。「差し戻し」だけが新設。 */
export const KEIRI_STATUSES = ['未請求', '請求済み', '請求不要', '差し戻し'] as const;
export type KeiriStatus = (typeof KEIRI_STATUSES)[number];

/** 決済方法。オンラインの申込は Stripe、それ以外は通常（grow で請求）。 */
export const PAY_METHODS = ['通常', 'Stripe'] as const;

// ---- 型 ---------------------------------------------------------------------

export type InquiryEntry = {
  id: string;          // 申込のID（UUID）
  inquiryId: string;   // 台帳の行のID
  kind: string;        // 種別
  courseName: string;  // 講座名（HP フォームではフォーム名）
  wish: string;        // 希望コース
  appliedAt: string;   // 申込日（YYYY-MM-DD HH:MM。時刻が分からなければ日付だけ）
  eventDate: string;   // 実施日
  route: string;       // 経路（HPフォーム／教室入力／移行）
  intakeId: string;    // 受付ID（HP フォームの送信ID）
  plan: string;        // 受講コース（入塾の行だけ）
  startMonth: string;  // 開始月（入塾の行だけ。YYYY-MM）
  handover: string;    // 経理への申し送り
  note: string;        // 備考（フォームの相談事項・お問い合わせ内容）
  payMethod: string;   // 決済方法（通常／Stripe）
  paidDate: string;    // 支払日（Stripe のときだけ。YYYY-MM-DD）
  keiriStatus: string; // 経理状況
  growDate: string;    // grow入力日（「請求済み」にしたときに自動で入る）
  growBy: string;      // grow入力者
  keiriMemo: string;   // 経理メモ
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
};

/** 申込履歴シートの見出し（Apps Script の INQUIRY_ENTRY_HEADERS と同じ順。末尾の「削除」は Apps Script だけが持つ）。 */
export const ENTRY_FIELDS: { key: keyof InquiryEntry; header: string }[] = [
  { key: 'id', header: 'ID' },
  { key: 'inquiryId', header: '問合せID' },
  { key: 'kind', header: '種別' },
  { key: 'courseName', header: '講座名' },
  { key: 'wish', header: '希望コース' },
  { key: 'appliedAt', header: '申込日' },
  { key: 'eventDate', header: '実施日' },
  { key: 'route', header: '経路' },
  { key: 'intakeId', header: '受付ID' },
  { key: 'plan', header: '受講コース' },
  { key: 'startMonth', header: '開始月' },
  { key: 'handover', header: '経理への申し送り' },
  { key: 'note', header: '備考' },
  { key: 'payMethod', header: '決済方法' },
  { key: 'paidDate', header: '支払日' },
  { key: 'keiriStatus', header: '経理状況' },
  { key: 'growDate', header: 'grow入力日' },
  { key: 'growBy', header: 'grow入力者' },
  { key: 'keiriMemo', header: '経理メモ' },
  { key: 'createdAt', header: '作成日時' },
  { key: 'createdBy', header: '作成者' },
  { key: 'updatedAt', header: '更新日時' },
  { key: 'updatedBy', header: '更新者' },
];

/** 経理画面から書ける項目（API もこの4つだけを受け付ける）。grow入力日・入力者はサーバが入れる。 */
export const KEIRI_EDIT_KEYS = ['keiriStatus', 'keiriMemo', 'payMethod', 'paidDate'] as const;
export type KeiriEditKey = (typeof KEIRI_EDIT_KEYS)[number];
export type KeiriEdit = Pick<InquiryEntry, KeiriEditKey>;

export function emptyEntry(): InquiryEntry {
  const out = {} as Record<string, string>;
  for (const f of ENTRY_FIELDS) out[f.key] = '';
  return out as InquiryEntry;
}

/** 見出し名キーのオブジェクト（シートの1行）→ InquiryEntry。 */
export function entryFromSheetRow(r: Record<string, unknown>): InquiryEntry {
  const out = emptyEntry() as Record<string, string>;
  for (const f of ENTRY_FIELDS) {
    const v = r?.[f.header];
    out[f.key] = v == null ? '' : String(v).trim();
  }
  return out as InquiryEntry;
}

/** InquiryEntry → 見出し名キーのオブジェクト（Apps Script へ渡す形）。 */
export function entryToSheetRow(e: Partial<InquiryEntry>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of ENTRY_FIELDS) if (f.key in e) out[f.header] = String(e[f.key] ?? '');
  return out;
}

// ---- フォーム → 種別 ---------------------------------------------------------

/**
 * フォーム名と希望コースから、申込の種別を決める。申込でないもの（資料請求・お問い合わせ・相談）は '' を返し、
 * 申込履歴を作らない。
 *
 * 迷うものは申込として残す（経理画面に出て、要らなければ経理が「請求不要」にできる。出ないと請求が漏れる）。
 * フォーム名を優先し、フォーム名が無いとき（Webhook の URL に ?form= が無いフォーム）は希望コースで決める。
 */
export function entryKindOf(formName: string, course: string): EntryKind | '' {
  const form = (formName || '').trim();
  const s = form || (course || '').trim();
  if (!s) return '';
  if (/入塾|入会/.test(s)) return '入塾';
  if (/模試/.test(s)) return '模試';
  if (/講習|夏期|冬期|春期|秋期/.test(s)) return '講習会';
  if (/体験/.test(s)) return '体験';
  if (/資料請求|問い合わせ|問合せ|問合わせ|相談|見学/.test(s)) return '';
  // フォーム名があってここまで来たものは講座・イベントの申込とみなす（高専攻略講座・英検直前対策・合宿 など）
  if (form) return 'その他イベント';
  if (/申込|申し込み|講座|特訓|対策|合宿|セミナー|イベント|説明会/.test(s)) return 'その他イベント';
  return '';
}

/** 申込の重複を見分けるキー（同じ人・同じ分・同じフォーム）。取り込みと過去分の取り込みで二重に作らないため。 */
export function entryKey(e: Pick<InquiryEntry, 'inquiryId' | 'appliedAt' | 'courseName'>): string {
  return [e.inquiryId, e.appliedAt, e.courseName].join('|');
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s);

/** HP フォームの1件から申込履歴の1行を作る。申込でないフォームなら null。 */
export function entryFromIntake(p: {
  id: string;
  inquiryId: string;
  formName: string;
  course: string;
  consult: string;
  message: string;
  extras: string;
  submissionId: string;
  todayIso: string;
  timeHm: string;
  campus: string;
  ts: string;
  user: string;
}): InquiryEntry | null {
  const kind = entryKindOf(p.formName, p.course);
  if (!kind) return null;
  const note = [p.consult ? `相談事項:${p.consult}` : '', p.message, p.extras].map((s) => (s || '').trim()).filter(Boolean).join(' ／ ');
  return {
    ...emptyEntry(),
    id: p.id,
    inquiryId: p.inquiryId,
    kind,
    courseName: p.formName,
    wish: p.course,
    // 時刻は「09:05」の形にそろえる（備考から起こした申込 parseNoteChunks と同じキーになるように）
    appliedAt: p.timeHm ? `${p.todayIso} ${p.timeHm.replace(/^(\d):/, '0$1:')}` : p.todayIso,
    route: 'HPフォーム',
    intakeId: p.submissionId,
    note: clip(note, 1000),
    payMethod: p.campus === 'オンライン' ? 'Stripe' : '通常',
    keiriStatus: '未請求',
    createdAt: p.ts, createdBy: p.user, updatedAt: p.ts, updatedBy: p.user,
  };
}

// ---- 過去分の取り込み（台帳の備考から申込を起こす） ---------------------------

export type NoteChunk = { appliedAt: string; formName: string; course: string; body: string };

/**
 * 台帳の備考から、HP フォームの記録（lib/inquiryIntake.ts の buildNoteChunk が書いた行）を取り出す。
 *   [11/20 10:08 HPフォーム:冬期講習お申込（小学生）] 希望コース:… ／ 相談事項:… ／ 内容:…
 * 年は書かれていないので、今日より先の月日は前の年とみなす。
 * 本文は記録の1行目だけを取る。2行目以降は、フォームの本文の続きなのか教室が書いた追客のメモなのかを
 * 見分けられないため取らない（追客のメモを経理画面に出さないことを優先する）。
 */
export function parseNoteChunks(note: string, todayIso: string): NoteChunk[] {
  const lines = (note || '').replace(/\r\n?/g, '\n').split('\n');
  const head = /^\[(\d{1,2})\/(\d{1,2})(?: (\d{1,2}):(\d{2}))? HPフォーム(?::([^\]]*))?\]\s?(.*)$/;
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const out: NoteChunk[] = [];
  for (const line of lines) {
    const m = head.exec(line);
    if (m) {
      const mo = Number(m[1]);
      const d = Number(m[2]);
      const y = mo > tm || (mo === tm && d > td) ? ty - 1 : ty;
      const date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const time = m[3] ? ` ${String(Number(m[3])).padStart(2, '0')}:${m[4]}` : '';
      const first = m[6] || '';
      const course = /希望コース:(.*?)(?: ／ |$)/.exec(first)?.[1]?.trim() ?? '';
      const rest = first.replace(/希望コース:.*?(?: ／ |$)/, '').replace(/^内容:/, '').trim();
      out.push({ appliedAt: date + time, formName: (m[5] || '').trim(), course, body: clip(rest === '（本文なし）' ? '' : rest, 1000) });
    }
  }
  return out;
}

/**
 * 台帳の備考にある HP フォームの記録から、まだ申込履歴に無い申込を起こす。
 * since（YYYY-MM-DD）以降の申込だけを対象にする。経理状況は「未請求」で作る。
 */
export function backfillEntries(
  records: InquiryRecord[],
  existing: InquiryEntry[],
  opts: { since: string; todayIso: string; ts: string; user: string; newId: () => string },
): InquiryEntry[] {
  const have = new Set(existing.map(entryKey));
  const out: InquiryEntry[] = [];
  for (const r of records) {
    for (const c of parseNoteChunks(r.note, opts.todayIso)) {
      if (c.appliedAt.slice(0, 10) < opts.since) continue;
      const kind = entryKindOf(c.formName, c.course);
      if (!kind) continue;
      const e: InquiryEntry = {
        ...emptyEntry(),
        id: opts.newId(),
        inquiryId: r.id,
        kind,
        courseName: c.formName,
        wish: c.course,
        appliedAt: c.appliedAt,
        route: '移行',
        note: c.body,
        payMethod: r.campus === 'オンライン' ? 'Stripe' : '通常',
        keiriStatus: '未請求',
        createdAt: opts.ts, createdBy: opts.user, updatedAt: opts.ts, updatedBy: opts.user,
      };
      const k = entryKey(e);
      if (have.has(k)) continue;
      have.add(k);
      out.push(e);
    }
  }
  return out.sort((a, b) => (a.appliedAt < b.appliedAt ? -1 : a.appliedAt > b.appliedAt ? 1 : 0));
}

// ---- 経理画面の1行 -----------------------------------------------------------

export type SchoolLevel = 'elementary' | 'junior' | 'other';

/** 経理画面の1行。申込履歴に、台帳の生徒・保護者の項目を付けたもの。追客の項目（連絡・体験・面談）は入れない。 */
export type KeiriRow = InquiryEntry & {
  found: boolean;        // 台帳の行が見つかったか（削除されていれば false）
  campus: string;
  no: number;
  studentName: string;
  kana: string;
  grade: string;
  level: SchoolLevel;
  school: string;
  guardianName: string;
  guardianKana: string;
  postal: string;
  address: string;
  phone: string;
  email: string;
  referrer: string;
  sibling: boolean;      // 同じ電話番号で別の氏名の行が台帳にある
};

export function levelOf(grade: string): SchoolLevel {
  const g = (grade || '').replace(/[\s　]/g, '');
  if (g.startsWith('小')) return 'elementary';
  if (g.startsWith('中')) return 'junior';
  return 'other';
}

/** 「佐藤 美咲（さとう みさき）」→ 氏名とふりがなに分ける（HP フォームの取り込みがこの形で保護者名に入れる）。 */
export function splitGuardian(v: string): { name: string; kana: string } {
  const m = /^(.*?)[（(]([^（()）]*)[)）]\s*$/.exec((v || '').trim());
  return m ? { name: m[1].trim(), kana: m[2].trim() } : { name: (v || '').trim(), kana: '' };
}

const digitsOf = (s: string) => (s || '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[^0-9]/g, '');
const nameKey = (s: string) => (s || '').replace(/[\s　]/g, '');

/** 申込履歴（請求が出る種別だけ）に台帳の項目を付けて、新しい申込から順に返す。 */
export function buildKeiriRows(records: InquiryRecord[], entries: InquiryEntry[]): KeiriRow[] {
  const byId = new Map(records.map((r) => [r.id, r]));
  const byPhone = new Map<string, Set<string>>();
  for (const r of records) {
    const d = digitsOf(r.phone);
    if (d.length < 10 || !nameKey(r.studentName)) continue;
    if (!byPhone.has(d)) byPhone.set(d, new Set());
    byPhone.get(d)!.add(nameKey(r.studentName));
  }
  const rows: KeiriRow[] = [];
  for (const e of entries) {
    if (!BILLABLE_KINDS.includes(e.kind)) continue;
    const r = byId.get(e.inquiryId);
    const g = splitGuardian(r?.guardianName ?? '');
    rows.push({
      ...e,
      keiriStatus: (KEIRI_STATUSES as readonly string[]).includes(e.keiriStatus) ? e.keiriStatus : '未請求',
      found: !!r,
      campus: r?.campus ?? '',
      no: r?.no ?? 0,
      studentName: r?.studentName ?? '',
      kana: r?.kana ?? '',
      grade: r?.grade ?? '',
      level: levelOf(r?.grade ?? ''),
      school: r?.school ?? '',
      guardianName: g.name,
      guardianKana: g.kana,
      postal: r?.postal ?? '',
      address: r?.address ?? '',
      phone: r?.phone ?? '',
      email: r?.email ?? '',
      referrer: r?.referrer ?? '',
      sibling: !!r && (byPhone.get(digitsOf(r.phone))?.size ?? 0) > 1,
    });
  }
  return rows.sort((a, b) => (a.appliedAt < b.appliedAt ? 1 : a.appliedAt > b.appliedAt ? -1 : 0));
}

// ---- 経理画面からの保存 -------------------------------------------------------

export type KeiriValidation = { ok: true; value: KeiriEdit } | { ok: false; errors: string[] };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 経理画面から届いた値を確かめる。4項目以外は見ない（台帳の項目や申込の内容が混ざっていても捨てる）。 */
export function validateKeiriEdit(raw: unknown): KeiriValidation {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const s = (k: string) => (b[k] == null ? '' : String(b[k]).trim());
  const value: KeiriEdit = { keiriStatus: s('keiriStatus'), keiriMemo: s('keiriMemo'), payMethod: s('payMethod'), paidDate: s('paidDate') };
  const errors: string[] = [];
  if (!(KEIRI_STATUSES as readonly string[]).includes(value.keiriStatus)) errors.push('経理状況を選んでください');
  if (value.keiriMemo.length > 1000) errors.push('経理メモは1000字までです');
  if (value.keiriStatus === '差し戻し' && !value.keiriMemo) errors.push('差し戻しにするときは経理メモを書いてください');
  if (value.payMethod && !(PAY_METHODS as readonly string[]).includes(value.payMethod)) errors.push('決済方法を選び直してください');
  if (value.paidDate && !ISO_DATE.test(value.paidDate)) errors.push('支払日は日付で入れてください');
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

/** 経理画面で編集を始めた時点の値（衝突の検知に使う）。4項目だけを読む。 */
export function keiriBaseFrom(raw: unknown): KeiriEdit | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  const s = (k: string) => (b[k] == null ? '' : String(b[k]).trim());
  return { keiriStatus: s('keiriStatus') || '未請求', keiriMemo: s('keiriMemo'), payMethod: s('payMethod'), paidDate: s('paidDate') };
}

/**
 * この保存で書く項目（patch）と、その項目の編集を始めた時点の値（expect）。
 * 「請求済み」にしたときは grow入力日・入力者を入れ、「請求済み」から外したときは消す。
 */
export function keiriPatch(
  base: KeiriEdit, next: KeiriEdit, user: string, todayIso: string,
): { patch: Partial<InquiryEntry>; expect: Partial<InquiryEntry> } {
  const patch: Partial<InquiryEntry> = {};
  const expect: Partial<InquiryEntry> = {};
  for (const k of KEIRI_EDIT_KEYS) {
    if (base[k] === next[k]) continue;
    patch[k] = next[k];
    expect[k] = base[k];
  }
  if ('keiriStatus' in patch) {
    if (next.keiriStatus === '請求済み') { patch.growDate = todayIso; patch.growBy = user; }
    else if (base.keiriStatus === '請求済み') { patch.growDate = ''; patch.growBy = ''; }
  }
  return { patch, expect };
}

// ---- 表示・CSV ---------------------------------------------------------------

/** 申込日の月（YYYY-MM）。 */
export function monthOfEntry(appliedAt: string): string {
  return /^\d{4}-\d{2}/.test(appliedAt) ? appliedAt.slice(0, 7) : '';
}

/** 「2026-12-03 10:08」→「12/3 10:08」。 */
export function shortAppliedAt(appliedAt: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}:\d{2}))?/.exec(appliedAt || '');
  if (!m) return appliedAt || '';
  return `${Number(m[2])}/${Number(m[3])}${m[4] ? ` ${m[4]}` : ''}`;
}

const CSV_COLS: { label: string; get: (r: KeiriRow) => string }[] = [
  { label: '経理状況', get: (r) => r.keiriStatus },
  { label: '決済方法', get: (r) => r.payMethod },
  { label: '申込日', get: (r) => r.appliedAt },
  { label: '支払日', get: (r) => r.paidDate },
  { label: 'お子様名', get: (r) => r.studentName },
  { label: 'ふりがな', get: (r) => r.kana },
  { label: '学年', get: (r) => r.grade },
  { label: '受講校舎', get: (r) => r.campus },
  { label: '学校名', get: (r) => r.school },
  { label: '保護者名', get: (r) => r.guardianName },
  { label: '保護者名ふりがな', get: (r) => r.guardianKana },
  { label: '郵便番号', get: (r) => r.postal },
  { label: '住所', get: (r) => r.address },
  { label: '電話番号', get: (r) => r.phone },
  { label: 'メールアドレス', get: (r) => r.email },
  { label: '申込フォーム', get: (r) => r.courseName },
  { label: '希望コース', get: (r) => r.wish },
  { label: 'ご紹介友人名', get: (r) => r.referrer },
  { label: 'お問い合わせ内容', get: (r) => r.note },
  { label: '経理メモ', get: (r) => r.keiriMemo },
  { label: 'grow入力日', get: (r) => r.growDate },
  { label: 'grow入力者', get: (r) => r.growBy },
];

/** 経理画面の CSV（この画面の項目だけ。Excel で開けるよう BOM を付ける）。 */
export function keiriCsv(rows: KeiriRow[]): string {
  // 先頭が = + - @ の値は Excel が数式として実行するので、' を付けて文字として開かせる
  const cell = (v: string) => {
    const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines = [CSV_COLS.map((c) => cell(c.label)).join(',')];
  for (const r of rows) lines.push(CSV_COLS.map((c) => cell(c.get(r) ?? '')).join(','));
  return '﻿' + lines.join('\r\n');
}
