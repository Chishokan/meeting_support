// 問合せ管理「変更の申請」（lib/inquiry/changes.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcByDays, changeByEntry, makesSkip, nextStatus, parseNum, validateChange, billingText, detailText,
  type InquiryChange,
} from './changes.ts';

const TODAY = '2026-12-23';
const base = { offeredOn: '2026-12-20', reason: '帰省のため' };

test('回数計算：これまでの申請シートの金額と一致する（税抜価格, 教材費, テスト代, 日数, 参加, 税込金額）', () => {
  const cases: [number, number, number, number, number, number][] = [
    [23000, 1500, 0, 7, 2, 8800], [23000, 1500, 0, 7, 4, 15400], [25000, 2000, 3000, 7, 3, 15400],
    [25000, 0, 0, 6, 4, 18700], [25000, 0, 0, 6, 5, 23100], [42000, 4000, 0, 14, 6, 23100],
    [46000, 4000, 3500, 14, 11, 41800], [42000, 2000, 3000, 13, 9, 34100], [42000, 2000, 3000, 13, 7, 27500],
    [42000, 4000, 0, 14, 9, 31900], [42000, 2000, 3000, 13, 10, 37400], [15000, 2000, 0, 7, 3, 8800],
    [15000, 2000, 0, 7, 4, 11000], [30000, 0, 0, 6, 1, 5500], [30000, 0, 0, 6, 2, 11000], [30000, 0, 0, 6, 3, 16500],
    [30000, 0, 0, 6, 5, 27500], [25000, 0, 0, 6, 2, 9900],
  ];
  const tax = (v: number) => (v * 11) / 10;
  for (const [p, m, t, days, attend, want] of cases) {
    assert.equal(calcByDays({ price: tax(p), material: tax(m), test: tax(t), days, attend })?.amount, want, `${p} ${attend}/${days}`);
  }
});

test('回数計算：ちょうど1,000円単位なら切り上げない。全部の日に出れば通常の料金', () => {
  assert.equal(calcByDays({ price: 33000, material: 0, test: 0, days: 6, attend: 3 })?.amount, 16500);
  assert.equal(calcByDays({ price: 25300, material: 1650, test: 0, days: 7, attend: 7 })?.amount, 25300);
  assert.equal(calcByDays({ price: 25300, material: 1650, test: 0, days: 7, attend: 8 }), null);
  assert.equal(calcByDays({ price: 1650, material: 1650, test: 0, days: 7, attend: 1 }), null);
});

test('計算の式を残す', () => {
  assert.equal(calcByDays({ price: 25300, material: 1650, test: 0, days: 7, attend: 2 })?.formula, '（23,000−1,500）÷7×2＋1,500＝7,643 → 8,000×1.1');
});

test('金額の読み取り（全角・カンマ・円）', () => {
  assert.equal(parseNum('1,650円'), 1650);
  assert.equal(parseNum('１６５０'), 1650);
  assert.equal(parseNum(''), null);
  assert.ok(Number.isNaN(parseNum('千円')));
  assert.ok(Number.isNaN(parseNum('-100')));
});

test('キャンセル：請求なしは0円、一部だけ請求は金額が必須', () => {
  const none = validateChange({ ...base, kind: 'キャンセル', billing: '請求なし', amount: '999' }, TODAY);
  assert.ok(none.ok && none.value.amount === 0);
  const part = validateChange({ ...base, kind: 'キャンセル', billing: '一部だけ請求', amount: '' }, TODAY);
  assert.ok(!part.ok && part.errors.amount);
  const zero = validateChange({ ...base, kind: 'キャンセル', billing: '一部だけ請求', amount: '0' }, TODAY);
  assert.ok(!zero.ok && zero.errors.amount);
  const ok = validateChange({ ...base, kind: 'キャンセル', billing: '一部だけ請求', amount: '1,650' }, TODAY);
  assert.ok(ok.ok && ok.value.amount === 1650);
});

test('回数計算：サーバでも計算し直し、手で直した金額と計算どおりの金額を両方残す', () => {
  const calc = { price: '25,300', material: '1650', test: '', days: '7', attend: '2' };
  const a = validateChange({ ...base, kind: '回数計算', calc: { ...calc, auto: 1 } }, TODAY);
  assert.ok(a.ok && a.value.amount === 8800 && a.value.calc?.auto === 8800);
  const b = validateChange({ ...base, kind: '回数計算', calc, amount: '6930' }, TODAY);
  assert.ok(b.ok && b.value.amount === 6930 && b.value.calc?.auto === 8800);
  const c = validateChange({ ...base, kind: '回数計算', calc: { ...calc, attend: '9' } }, TODAY);
  assert.ok(!c.ok && c.errors.attend);
});

test('共通：申し出日・理由・種類', () => {
  const r = validateChange({ kind: '締切後の申込', offeredOn: '2026-12-24', reason: '' }, TODAY);
  assert.ok(!r.ok && r.errors.offeredOn && r.errors.reason);
  const d = validateChange({ ...base, kind: '締切後の申込', offeredOn: '2026-02-31' }, TODAY);
  assert.ok(!d.ok && d.errors.offeredOn);
  assert.ok(!validateChange({ ...base, kind: '退会' }, TODAY).ok);
  const ok = validateChange({ ...base, kind: '締切後の申込' }, TODAY);
  assert.ok(ok.ok && ok.value.amount === null);
  const campus = validateChange({ ...base, kind: '他校舎受講', campusTo: '火星校' }, TODAY);
  assert.ok(!campus.ok && campus.errors.campusTo);
});

test('状態の動かし方', () => {
  assert.equal(nextStatus('申請中', 'done'), '処理済み');
  assert.equal(nextStatus('申請中', 'return'), '差し戻し');
  assert.equal(nextStatus('差し戻し', 'edit'), '申請中');
  assert.equal(nextStatus('差し戻し', 'done'), null);       // 直して出し直してもらう
  assert.equal(nextStatus('処理済み', 'edit'), null);
  assert.equal(nextStatus('処理済み', 'withdraw'), null);
  assert.equal(nextStatus('処理済み', 'reopen'), '申請中');
  assert.equal(nextStatus('取り下げ', 'edit'), null);
});

const ch = (p: Partial<InquiryChange>): InquiryChange => ({
  id: 'c', entryId: 'e1', inquiryId: 'r1', status: '申請中', kind: 'キャンセル', offeredOn: '2026-12-20', billing: '請求なし', amount: 0,
  calc: null, campusTo: '', reason: '帰省', requestedBy: '太田', requestedAt: '2026-12-20T01:00:00Z', keiriComment: '', handledBy: '', handledAt: '', version: 1, ...p,
});

test('申込ごとに見せる申請：終わっていないものを優先し、取り下げは出さない', () => {
  const m = changeByEntry([
    ch({ id: 'old-open', status: '差し戻し', requestedAt: '2026-12-01T00:00:00Z' }),
    ch({ id: 'done', status: '処理済み', requestedAt: '2026-12-10T00:00:00Z' }),
    ch({ id: 'x', entryId: 'e2', status: '取り下げ' }),
  ]);
  assert.equal(m.get('e1')?.id, 'old-open');
  assert.equal(m.has('e2'), false);
});

test('請求なしのキャンセルだけ、未請求の申込を請求不要にする（請求済みは触らない）', () => {
  assert.equal(makesSkip(ch({}), '未請求'), true);
  assert.equal(makesSkip(ch({}), '請求済み'), false);
  assert.equal(makesSkip(ch({ billing: '一部だけ請求', amount: 1650 }), '未請求'), false);
});

test('一覧の文言', () => {
  assert.equal(billingText(ch({})), '請求なし');
  assert.equal(billingText(ch({ billing: '一部だけ請求', amount: 1650 })), '1,650円を請求');
  assert.equal(billingText(ch({ kind: '他校舎受講', billing: '', amount: null })), '金額の変更なし');
  assert.equal(detailText(ch({ kind: '回数計算', calc: { price: 1, material: 0, test: 0, days: 7, attend: 2, auto: 8800 } })), '7日のうち2日参加');
});
