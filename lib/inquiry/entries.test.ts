// 問合せ管理の申込履歴・経理画面（lib/inquiry/entries.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backfillEntries,
  buildKeiriRows,
  emptyEntry,
  entryFromIntake,
  entryFromSheetRow,
  entryKey,
  entryKindOf,
  entryToSheetRow,
  fillGuardian,
  gradeFromForm,
  courseOf,
  isReapplied,
  lastReceivedAt,
  keiriBaseFrom,
  keiriCsv,
  keiriPatch,
  mergeSavedEntry,
  nameKey,
  noteItems,
  noteValue,
  optimisticRow,
  parseNoteChunks,
  samePerson,
  splitGuardian,
  validateKeiriEdit,
  ENTRY_FIELDS,
  type InquiryEntry,
} from './entries.ts';
import { emptyInput, type InquiryRecord } from '../inquiryRecords.ts';

function rec(p: Partial<InquiryRecord>): InquiryRecord {
  return {
    ...emptyInput('日野校'),
    id: 'r1', no: 3, date: '2026-11-20', studentName: '佐藤 陽向', grade: '中１', phone: '090-0000-0001',
    createdAt: '2026/11/20 10:00', createdBy: 'HPフォーム', updatedAt: '2026/11/20 10:00', updatedBy: 'HPフォーム',
    ...p,
  };
}

function ent(p: Partial<InquiryEntry>): InquiryEntry {
  return { ...emptyEntry(), id: 'e1', inquiryId: 'r1', kind: '講習会', courseName: '冬期講習お申込（中学生）', appliedAt: '2026-12-03 10:08', keiriStatus: '未請求', ...p };
}

const intake = (p: Partial<Parameters<typeof entryFromIntake>[0]>) => entryFromIntake({
  id: 'e1', inquiryId: 'r1', formName: '', course: '', consult: '', message: '', extras: '', submissionId: '',
  todayIso: '2026-12-03', timeHm: '10:08', campus: '日野校', ts: '2026/12/03 10:08', user: 'HPフォーム', ...p,
});

// ---- 種別の判定 ----------------------------------------------------------------

test('フォーム名から種別を決める', () => {
  assert.equal(entryKindOf('冬期講習お申込（中学生）', ''), '講習会');
  assert.equal(entryKindOf('本番レベル模試', ''), '模試');
  assert.equal(entryKindOf('入塾申込フォーム（県立中受検）', ''), '入塾');
  assert.equal(entryKindOf('無料体験授業', ''), '体験');
  assert.equal(entryKindOf('高専攻略講座', ''), 'その他イベント');
  assert.equal(entryKindOf('英検直前対策のお申込', ''), 'その他イベント');
});

test('資料請求・お問い合わせ・相談は申込にしない', () => {
  assert.equal(entryKindOf('資料請求', ''), '');
  assert.equal(entryKindOf('お問い合わせ', '冬期講習について'), '');
  assert.equal(entryKindOf('学習相談', ''), '');
  assert.equal(entryKindOf('', ''), '');
});

test('フォーム名が無いときは希望コースで決める（当てはまらなければ申込にしない）', () => {
  assert.equal(entryKindOf('', '冬期講習会セット'), '講習会');
  assert.equal(entryKindOf('', '本番レベル模試＋セミナー'), '模試');
  assert.equal(entryKindOf('', '高専攻略講座 セット受講'), 'その他イベント');
  assert.equal(entryKindOf('', '中１数学'), '');
});

// ---- HP フォーム → 申込履歴 ----------------------------------------------------

test('申込のフォームは申込履歴の1行になる（未請求・経路は HPフォーム）', () => {
  const e = intake({ formName: '冬期講習お申込（中学生）', course: '中1・2冬期講習会', message: '12/29は午後から参加します。', submissionId: 's-1' });
  assert.ok(e);
  assert.equal(e.kind, '講習会');
  assert.equal(e.courseName, '冬期講習お申込（中学生）');
  assert.equal(e.wish, '中1・2冬期講習会');
  assert.equal(e.appliedAt, '2026-12-03 10:08');
  assert.equal(e.route, 'HPフォーム');
  assert.equal(e.intakeId, 's-1');
  assert.equal(e.keiriStatus, '未請求');
  assert.equal(e.payMethod, '通常');
  assert.equal(e.note, '12/29は午後から参加します。');
});

test('申込でないフォームは申込履歴を作らない', () => {
  assert.equal(intake({ formName: '資料請求', course: '' }), null);
});

test('オンラインの申込は決済方法が Stripe で始まる', () => {
  assert.equal(intake({ formName: '冬期講習お申込（小学生）', campus: 'オンライン' })?.payMethod, 'Stripe');
});

test('時刻は 09:05 の形にそろえる（備考から起こした申込と同じキーになる）', () => {
  assert.equal(intake({ formName: '本番レベル模試', timeHm: '9:05' })?.appliedAt, '2026-12-03 09:05');
});

// ---- シートの行との行き来 -------------------------------------------------------

test('見出し名の行と InquiryEntry を行き来できる', () => {
  const e = ent({ keiriMemo: '確認中', payMethod: 'Stripe', paidDate: '2026-12-04' });
  const row = entryToSheetRow(e);
  assert.equal(Object.keys(row).length, ENTRY_FIELDS.length);
  assert.equal(row['経理状況'], '未請求');
  assert.deepEqual(entryFromSheetRow(row), e);
});

test('entryToSheetRow は渡した項目だけを見出し名にする（patch 用）', () => {
  assert.deepEqual(entryToSheetRow({ keiriStatus: '請求済み', growBy: '宮ケ中葉子' }), { 経理状況: '請求済み', grow入力者: '宮ケ中葉子' });
});

// ---- 備考から申込を起こす -------------------------------------------------------

const NOTE = [
  '[12/3 10:08 HPフォーム:冬期講習お申込（中学生）] 希望コース:中1・2冬期講習会 ／ 内容:12/29は午後から参加します。',
  '2行目の続きです',
  '【校舎違い】フォームの受講校舎:駅前校（台帳は 日野校）',
  '[11/19 21:16 HPフォーム:本番レベル模試] 希望コース:本番レベル模試＋セミナー',
  '[11/5 9:30 HPフォーム:資料請求] （本文なし）',
  '11/6 電話。母と話した',
].join('\n');

test('備考の HP フォームの記録を取り出す（年は今日から決める）', () => {
  const c = parseNoteChunks(NOTE, '2026-12-07');
  assert.equal(c.length, 3);
  assert.deepEqual(c[0], { appliedAt: '2026-12-03 10:08', formName: '冬期講習お申込（中学生）', course: '中1・2冬期講習会', body: '12/29は午後から参加します。' });
  assert.equal(c[1].appliedAt, '2026-11-19 21:16');
  assert.equal(c[1].course, '本番レベル模試＋セミナー');
  assert.equal(c[2].appliedAt, '2026-11-05 09:30');
  assert.equal(c[2].body, ''); // 次の行（教室が書いた追客のメモ）は取らない
});

test('今日より先の月日は前の年とみなす', () => {
  assert.equal(parseNoteChunks('[12/20 10:00 HPフォーム:冬期講習お申込] 希望コース:A', '2027-01-10')[0].appliedAt, '2026-12-20 10:00');
});

test('過去分の取り込み：since 以降の申込だけ・申込でないフォームは除く・既にある申込は足さない', () => {
  let n = 0;
  const opts = { since: '2026-11-01', todayIso: '2026-12-07', ts: '2026/12/07 17:00', user: '安藤純平（取り込み）', newId: () => `new-${++n}` };
  const fresh = backfillEntries([rec({ note: NOTE })], [], opts);
  assert.deepEqual(fresh.map((e) => [e.appliedAt, e.kind, e.courseName, e.route, e.keiriStatus]), [
    ['2026-11-19 21:16', '模試', '本番レベル模試', '移行', '未請求'],
    ['2026-12-03 10:08', '講習会', '冬期講習お申込（中学生）', '移行', '未請求'],
  ]);
  // 12月以降だけ
  assert.equal(backfillEntries([rec({ note: NOTE })], [], { ...opts, since: '2026-12-01' }).length, 1);
  // 取り込みで作った申込（同じ人・同じ分・同じフォーム）が既にあれば足さない
  const have = [ent({ appliedAt: '2026-12-03 10:08', courseName: '冬期講習お申込（中学生）' })];
  assert.deepEqual(backfillEntries([rec({ note: NOTE })], have, opts).map((e) => e.courseName), ['本番レベル模試']);
  // 2回目は何も足さない
  assert.equal(backfillEntries([rec({ note: NOTE })], fresh, opts).length, 0);
});

test('HP フォームの取り込みで作った申込と、備考から起こした申込は同じキーになる', () => {
  const a = intake({ formName: '冬期講習お申込（中学生）', timeHm: '10:08' })!;
  const b = backfillEntries([rec({ note: NOTE })], [], { since: '2026-12-01', todayIso: '2026-12-07', ts: '', user: '', newId: () => 'x' })[0];
  assert.equal(entryKey(a), entryKey(b));
});

// ---- 経理画面の行 ---------------------------------------------------------------

test('経理画面には請求が出る種別だけを出し、台帳の項目を付ける。追客の項目は付けない', () => {
  const records = [
    rec({ guardianName: '佐藤 美咲（さとう みさき）', contacted: '済', result: '講習会申込', closeDate: '2026-12-10' }),
    rec({ id: 'r2', studentName: '佐藤 大翔', grade: '小６', phone: '090-0000-0001' }),
  ];
  const rows = buildKeiriRows(records, [
    ent({ id: 'e1' }),
    ent({ id: 'e2', kind: '体験', appliedAt: '2026-12-04 09:00' }),
    ent({ id: 'e3', inquiryId: 'r2', kind: '模試', appliedAt: '2026-12-05 09:00', keiriStatus: '' }),
    ent({ id: 'e4', inquiryId: 'gone', kind: '入塾', appliedAt: '2026-12-01 09:00' }),
  ]);
  assert.deepEqual(rows.map((r) => r.id), ['e3', 'e1', 'e4']); // 体験は出さない。新しい申込から
  const r1 = rows[1];
  assert.equal(r1.studentName, '佐藤 陽向');
  assert.equal(r1.guardianName, '佐藤 美咲');
  assert.equal(r1.guardianKana, 'さとう みさき');
  assert.equal(r1.level, 'junior');
  assert.equal(r1.sibling, true); // 同じ電話番号で別の氏名
  assert.equal(rows[0].level, 'elementary');
  assert.equal(rows[0].keiriStatus, '未請求'); // 空欄は未請求として出す
  assert.equal(rows[2].found, false);
  for (const k of ['contacted', 'result', 'closeDate', 'trialDate', 'meetingDate', 'agreed']) assert.equal(k in r1, false);
});

test('2回目以降の申込で届いた保護者のふりがなを、台帳の保護者名に足す', () => {
  const kana = 'さとう みさき';
  assert.equal(fillGuardian('', '佐藤 美咲', kana), '佐藤 美咲（さとう みさき）');
  assert.equal(fillGuardian('佐藤 美咲', '佐藤　美咲', kana), '佐藤 美咲（さとう みさき）');   // 空白の違いは同じ人
  assert.equal(fillGuardian('佐藤 美咲（サトウ ミサキ）', '佐藤 美咲', kana), '佐藤 美咲（サトウ ミサキ）'); // 入っている値は変えない
  assert.equal(fillGuardian('佐藤 健一', '佐藤 美咲', kana), '佐藤 健一');                    // 別の保護者のふりがなは足さない
  assert.equal(fillGuardian('佐藤 美咲', '佐藤 美咲', ''), '佐藤 美咲');
  assert.equal(fillGuardian('佐藤 美咲', '', kana), '佐藤 美咲');
  assert.equal(fillGuardian('', '', kana), '');
  assert.equal(fillGuardian('佐藤 美咲', '佐藤 美咲', 'さ'.repeat(60)), '佐藤 美咲');        // 字数を超えるなら足さない
});

test('保護者名のかっこ書きをふりがなに分ける', () => {
  assert.deepEqual(splitGuardian('佐藤 美咲（さとう みさき）'), { name: '佐藤 美咲', kana: 'さとう みさき' });
  assert.deepEqual(splitGuardian('佐藤 美咲'), { name: '佐藤 美咲', kana: '' });
});

// ---- 経理画面からの保存 ---------------------------------------------------------

test('経理の保存は4項目だけを読む（氏名や申込の内容が混ざっていても捨てる）', () => {
  const v = validateKeiriEdit({ keiriStatus: '請求不要', keiriMemo: '塾生。授業料に含まれる', payMethod: '通常', paidDate: '', studentName: '書き換え', courseName: '書き換え', growBy: '偽' });
  assert.ok(v.ok);
  assert.deepEqual(Object.keys(v.value).sort(), ['keiriMemo', 'keiriStatus', 'paidDate', 'payMethod']);
});

test('経理状況は4つのどれか。差し戻しは経理メモが必須', () => {
  assert.equal(validateKeiriEdit({ keiriStatus: '入金済み' }).ok, false);
  assert.equal(validateKeiriEdit({ keiriStatus: '差し戻し', keiriMemo: '' }).ok, false);
  assert.equal(validateKeiriEdit({ keiriStatus: '差し戻し', keiriMemo: '受験級を確認中' }).ok, true);
  assert.equal(validateKeiriEdit({ keiriStatus: '未請求', payMethod: '現金' }).ok, false);
  assert.equal(validateKeiriEdit({ keiriStatus: '未請求', paidDate: '12/3' }).ok, false);
});

test('請求済みにすると grow入力日・入力者が入り、外すと消える。変えた項目だけを書く', () => {
  const base = keiriBaseFrom({ keiriStatus: '未請求', keiriMemo: '', payMethod: '通常', paidDate: '' })!;
  const done = keiriPatch(base, { ...base, keiriStatus: '請求済み' }, '宮ケ中葉子', '2026-12-08');
  assert.deepEqual(done.patch, { keiriStatus: '請求済み', growDate: '2026-12-08', growBy: '宮ケ中葉子' });
  assert.deepEqual(done.expect, { keiriStatus: '未請求' });

  const undo = keiriPatch({ ...base, keiriStatus: '請求済み' }, { ...base, keiriStatus: '差し戻し', keiriMemo: 'コースを確認中' }, '宮ケ中葉子', '2026-12-09');
  assert.deepEqual(undo.patch, { keiriStatus: '差し戻し', keiriMemo: 'コースを確認中', growDate: '', growBy: '' });

  const memoOnly = keiriPatch(base, { ...base, keiriMemo: '兄も申込済み' }, '宮ケ中葉子', '2026-12-08');
  assert.deepEqual(memoOnly.patch, { keiriMemo: '兄も申込済み' });
  assert.deepEqual(keiriPatch(base, base, '宮ケ中葉子', '2026-12-08').patch, {});
});

// ---- CSV ----------------------------------------------------------------------

test('CSV はこの画面の項目だけ。数式として開かれる値は文字にする', () => {
  const rows = buildKeiriRows([rec({ guardianName: '佐藤 美咲', result: '見送り' })], [ent({ note: '=HYPERLINK("http://x")', keiriMemo: '確認 "済"' })]);
  const csv = keiriCsv(rows);
  const [head, line] = csv.replace(/^﻿/, '').split('\r\n');
  assert.ok(head.startsWith('"経理状況","決済方法","申込日"'));
  assert.equal(head.includes('結果'), false);
  assert.ok(line.includes(`"'=HYPERLINK(""http://x"")"`));
  assert.ok(line.includes('"確認 ""済"""'));
  assert.equal(line.includes('見送り'), false);
});

// ---- 兄弟の判定 -----------------------------------------------------------------

test('同じ生徒が台帳に2行あっても兄弟にしない（空白・異体字・ふりがなだけの登録）', () => {
  const phone = '090-0000-0009';
  const records = [
    rec({ id: 'a', studentName: '髙橋 陽向', kana: 'たかはし ひなた', phone }),
    rec({ id: 'b', studentName: '高橋陽向', kana: '', phone, campus: 'その他' }),        // 異体字・空白なし
    rec({ id: 'c', studentName: 'たかはしひなた', kana: '', phone, campus: '未分類' }),   // ひらがなだけで登録
    rec({ id: 'd', studentName: '高橋　陽向', kana: 'タカハシ ヒナタ', phone }),          // カタカナのふりがな
  ];
  const rows = buildKeiriRows(records, [ent({ id: 'e1', inquiryId: 'a' })]);
  assert.equal(rows[0].sibling, false);
  assert.deepEqual(rows[0].siblingNames, []);
});

test('同じ電話番号で別の生徒がいれば兄弟にし、その生徒を出す（同じ兄弟の重複は1人にまとめる）', () => {
  const phone = '090-0000-0009';
  const records = [
    rec({ id: 'a', studentName: '髙橋 陽向', kana: 'たかはし ひなた', phone, grade: '中２' }),
    rec({ id: 'b', studentName: '高橋陽向', kana: '', phone }),
    rec({ id: 'c', studentName: '高橋 大翔', kana: 'たかはし はると', phone, grade: '小６', campus: '日野校' }),
    rec({ id: 'd', studentName: '髙橋大翔', kana: '', phone, grade: '小６', campus: 'その他' }),
    rec({ id: 'x', studentName: '田中 葵', phone: '090-1111-2222' }),
  ];
  const rows = buildKeiriRows(records, [ent({ id: 'e1', inquiryId: 'a' }), ent({ id: 'e2', inquiryId: 'x', appliedAt: '2026-12-01 09:00' })]);
  assert.equal(rows[0].sibling, true);
  assert.deepEqual(rows[0].siblingNames, ['高橋 大翔（小６・日野校）']);
  assert.equal(rows[1].sibling, false);
});

test('氏名のキーは空白・全角半角・異体字・カタカナをそろえる', () => {
  assert.equal(nameKey('山﨑　ＫＥＮ'), nameKey('山崎 ken'));
  assert.equal(nameKey('タカハシ'), nameKey('たかはし'));
  assert.equal(samePerson({ studentName: '渡邊 蓮', kana: '' }, { studentName: '渡辺蓮', kana: '' }), true);
  assert.equal(samePerson({ studentName: '佐藤 陽向', kana: 'さとう ひなた' }, { studentName: '佐藤 大翔', kana: 'さとう はると' }), false);
  assert.equal(samePerson({ studentName: '', kana: '' }, { studentName: '', kana: '' }), false);
});

// ---- フォームの内容を項目に分ける -----------------------------------------------

test('備考を項目に分ける（項目名を見出しに直す・同意は出さない・同じ見出しはまとめる）', () => {
  const note = 'your-chishokan:佐世保駅前校 ／ your-option-shogo:冬期講習会、県中入試チャレンジ会、実力判定テスト ／ your-option-nexta:いいえ ／ your-privacy:同意する ／ your-tokusho:同意する';
  assert.deepEqual(noteItems(note), [
    { label: '所属校舎', value: '佐世保駅前校' },
    { label: '申込講座', value: '冬期講習会、県中入試チャレンジ会、実力判定テスト' },
    { label: 'RED・ネクスタ所属', value: 'いいえ' },
  ]);
  assert.deepEqual(noteItems('your-option:ファイナルステージ ／ your-option-chu:正月特訓'), [{ label: '申込講座', value: 'ファイナルステージ、正月特訓' }]);
  assert.deepEqual(noteItems('your-select:中学3年生 ／ your-date:1月9日（土） ／ your-honban-date:12/6(日)10:00~ 来校 ／ your-check:本番レベル模試のお申し込み ／ friend-name:田中さん ／ your-number:2名'), [
    { label: '学年（フォームの選択）', value: '中学3年生' },
    { label: '希望日', value: '1月9日（土）' },
    { label: '受験日程', value: '12/6(日)10:00~ 来校' },
    { label: '申込内容', value: '本番レベル模試のお申し込み' },
    { label: 'ご紹介友人名', value: '田中さん' },
    { label: '参加人数', value: '2名' },
  ]);
});

test('項目名の無い部分はお問い合わせ内容にまとめる。知らない項目名はそのまま出す', () => {
  assert.deepEqual(noteItems('相談事項:送迎について ／ 兄も通っています。時間は18:30以降を希望 ／ your-zzz:あいう ／ your-privacy:同意する ／'), [
    { label: '相談事項', value: '送迎について' },
    { label: 'お問い合わせ内容', value: '兄も通っています。時間は18:30以降を希望' },
    { label: 'your-zzz', value: 'あいう' },
  ]);
  assert.deepEqual(noteItems(''), []);
  assert.equal(noteValue('your-option-nexta:はい', 'RED・ネクスタ所属'), 'はい');
  assert.equal(noteValue('', '申込講座'), '');
});

test('台帳の学年が空なら、フォームで選んだ学年を出す。希望コースが空なら申込講座を出す', () => {
  assert.equal(gradeFromForm('中学3年生'), '中３');
  assert.equal(gradeFromForm('新小6'), '新小６');
  assert.equal(gradeFromForm('小学6年生'), '小６');
  assert.equal(gradeFromForm('保護者'), '');
  const rows = buildKeiriRows([rec({ grade: '' })], [
    ent({ id: 'e1', wish: '', note: 'your-select:新小6 ／ your-option:冬期講習会' }),
    ent({ id: 'e2', wish: 'セット受講', note: 'your-option:冬期講習会', appliedAt: '2026-12-01 09:00' }),
  ]);
  assert.equal(rows[0].grade, '新小６');
  assert.equal(rows[0].level, 'elementary');
  assert.equal(courseOf(rows[0]), '冬期講習会');
  assert.equal(courseOf(rows[1]), 'セット受講');
  const head = keiriCsv(rows).split('\r\n')[0];
  assert.ok(head.includes('"REDネクスタ"') && head.includes('"兄弟"'));
});

// ---- 押してすぐ表示を変える -----------------------------------------------------

test('保存を待たずに出す行は、サーバと同じ決まりで grow入力日・入力者を入れる', () => {
  const row = buildKeiriRows([rec({})], [ent({ id: 'e1' })])[0];
  const done = optimisticRow(row, { keiriStatus: '請求済み', keiriMemo: '', payMethod: row.payMethod, paidDate: '' }, '宮ケ中葉子', '2026-12-08');
  assert.equal(done.keiriStatus, '請求済み');
  assert.equal(done.growDate, '2026-12-08');
  assert.equal(done.growBy, '宮ケ中葉子');
  assert.equal(done.studentName, row.studentName);
  const back = optimisticRow(done, { keiriStatus: '未請求', keiriMemo: '', payMethod: row.payMethod, paidDate: '' }, '宮ケ中葉子', '2026-12-08');
  assert.equal(back.growDate, '');
  assert.equal(back.growBy, '');
});

test('保存の結果は経理の項目だけを重ね、台帳の項目は残す', () => {
  const row = buildKeiriRows([rec({})], [ent({ id: 'e1' })])[0];
  const merged = mergeSavedEntry(row, { ...ent({ id: 'e1' }), keiriStatus: '請求不要', keiriMemo: '無料', updatedBy: '宮ケ中葉子', note: '書き換え' });
  assert.equal(merged.keiriStatus, '請求不要');
  assert.equal(merged.keiriMemo, '無料');
  assert.equal(merged.updatedBy, '宮ケ中葉子');
  assert.equal(merged.studentName, row.studentName);
  assert.equal(merged.note, row.note); // 申込の内容は保存の応答で上書きしない
});

// ---- 最終受付（問合せ管理の一覧の並び） --------------------------------------------

test('最終受付：HP フォームの再申込があれば、その日時が最終受付になる', () => {
  const note = '[12/10 09:30 HPフォーム:冬期講習お申込] 希望コース:中2\n[11/20 10:00 山田] 話せた\n[9/18 14:05 HPフォーム:資料請求] 内容:案内希望';
  const last = lastReceivedAt({ date: '2026-09-18', note }, '2026-12-11');
  assert.equal(last, '2026-12-10 09:30');
  assert.equal(isReapplied({ date: '2026-09-18', note }, last), true);
});

test('最終受付：フォームの記録が問い合わせ日と同じ日なら再申込ではない', () => {
  const r = { date: '2026-12-10', note: '[12/10 09:30 HPフォーム:資料請求] 内容:案内希望' };
  const last = lastReceivedAt(r, '2026-12-11');
  assert.equal(last, '2026-12-10 09:30');
  assert.equal(isReapplied(r, last), false);
});

test('最終受付：教室のメモ（[日付 名前]）は数えず、問い合わせ日のまま', () => {
  const r = { date: '2026-10-01', note: '[12/09 15:00 田中] 不通' };
  assert.equal(lastReceivedAt(r, '2026-12-11'), '2026-10-01');
});

test('最終受付：今日より先の月日は前の年の受付とみなす', () => {
  const r = { date: '2026-12-01', note: '[12/20 10:00 HPフォーム:冬期講習お申込] 希望コース:A' };
  // 2027-01-10 に見ると、12/20 は 2026-12-20
  assert.equal(lastReceivedAt(r, '2027-01-10'), '2026-12-20 10:00');
});

test('最終受付：問い合わせ日が読めず記録も無ければ空', () => {
  assert.equal(lastReceivedAt({ date: '5/21.6/29', note: '' }, '2026-12-11'), '');
  assert.equal(isReapplied({ date: '5/21.6/29', note: '' }, ''), false);
});

test('最終受付：新しい順に並べると再申込の人が上に来る', () => {
  const today = '2026-12-11';
  const rows = [
    { id: 'a', date: '2026-12-05', note: '' },
    { id: 'b', date: '2026-09-01', note: '[12/10 18:00 HPフォーム:冬期講習お申込] 希望コース:中3' },
    { id: 'c', date: '2026-11-30', note: '' },
  ];
  const order = rows.map((r) => ({ id: r.id, k: lastReceivedAt(r, today) })).sort((x, y) => y.k.localeCompare(x.k)).map((x) => x.id);
  assert.deepEqual(order, ['b', 'a', 'c']);
});
