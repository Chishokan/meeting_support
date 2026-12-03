// 週礼の表（weeklyBoard.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boardFromRows,
  boardSummary,
  campusTotal,
  carryOver,
  cleanCount,
  cleanEntry,
  cleanShared,
  delta,
  hasWeeklyBoard,
  rowSum,
  shortCampus,
  shortfall,
  type BoardRow,
} from './weeklyBoard.ts';

const row = (campus: string, data: unknown): BoardRow => ({ preshareId: 'p1', campus, data, updatedBy: '', updatedAt: '' });

test('hasWeeklyBoard / shortCampus: RED個別だけ。列の見出しは短く', () => {
  assert.equal(hasWeeklyBoard('RED個別'), true);
  assert.equal(hasWeeklyBoard('小中等部'), false);
  assert.equal(shortCampus('西海大島教室'), '大島');
  assert.equal(shortCampus('ネクスタ'), 'ネクスタ');
});

test('cleanCount: 全角・余計な文字を落とし、空欄は空のまま', () => {
  assert.equal(cleanCount('１２'), '12');
  assert.equal(cleanCount(' 07 '), '7');
  assert.equal(cleanCount('ー3'), '-3');
  assert.equal(cleanCount(''), '');
  assert.equal(cleanCount('abc'), '');
  assert.equal(cleanCount(0), '0');
});

test('cleanEntry: 知らない学年・false の☑は落とす', () => {
  const e = cleanEntry({ grades: { 中3: '17', 大学: '3', 中2: '' }, budget: '46', checks: { a: true, b: false }, memo: '休会 福田' });
  assert.deepEqual(e, { grades: { 中3: '17' }, budget: '46', trial: '', inquiries: '', memo: '休会 福田', checks: { a: true } });
});

test('cleanShared: 空の行は落とし、ID が無い・重なる行には ID を付ける', () => {
  const s = cleanShared({ thisWeek: [{ id: 'a', target: '中学生', group: '①成果共有', item: '■UP/DOWN TEL' }, { id: 'a', item: '■窓掲示' }, { id: '', item: '' }] });
  assert.equal(s.thisWeek.length, 2);
  assert.equal(s.thisWeek[0].id, 'a');
  assert.notEqual(s.thisWeek[1].id, 'a');
  assert.deepEqual(s.nextWeek, []);
});

test('boardFromRows: 全教室の枠を作り、保存済みの教室と KKTS の項目を入れる', () => {
  const b = boardFromRows('RED個別', [row('', { thisWeek: [{ id: 'x', item: '■再提案' }] }), row('大野教室', { grades: { 中3: '19' } }), row('よその教室', { grades: { 中3: '1' } })]);
  assert.equal(Object.keys(b.campuses).length, 7);
  assert.equal(b.campuses['大野教室'].grades['中3'], '19');
  assert.equal(b.campuses['広田教室'].grades['中3'], undefined);
  assert.equal(b.shared.thisWeek[0].item, '■再提案');
});

test('carryOver: 数値とメモは引き継ぎ、☑は外し、来週分が今週分になる', () => {
  const prev = boardFromRows('RED個別', [
    row('', { thisWeek: [{ id: 'a', item: '■テスト④入力' }], nextWeek: [{ id: 'b', item: '■窓掲示' }] }),
    row('大野教室', { grades: { 中3: '19' }, budget: '35', memo: '休会 清水', checks: { a: true } }),
  ]);
  const next = carryOver(prev);
  assert.deepEqual(next.campuses['大野教室'], { grades: { 中3: '19' }, budget: '35', trial: '', inquiries: '', memo: '休会 清水', checks: {} });
  assert.deepEqual(next.shared.thisWeek.map((i) => i.id), ['b']);
  assert.deepEqual(next.shared.nextWeek.map((i) => i.id), ['b']);
  // 写したものを直しても、前の週は変わらない
  next.campuses['大野教室'].grades['中3'] = '20';
  assert.equal(prev.campuses['大野教室'].grades['中3'], '19');
});

test('carryOver: 来週分が無ければ今週分を続ける', () => {
  const prev = boardFromRows('RED個別', [row('', { thisWeek: [{ id: 'a', item: '■再提案' }] })]);
  assert.deepEqual(carryOver(prev).shared.thisWeek.map((i) => i.id), ['a']);
});

test('計・過不足・増減・行の合計', () => {
  const e = cleanEntry({ grades: { 中3: '17', 中2: '11', 小6: '2' }, budget: '46' });
  assert.equal(campusTotal(e), 30);
  assert.equal(shortfall(e), -16);
  assert.equal(campusTotal(cleanEntry({})), null);
  assert.equal(shortfall(cleanEntry({ grades: { 中3: '1' } })), null);
  assert.equal(delta('19', '17'), 2);
  assert.equal(delta('', '17'), null);
  assert.equal(delta(30, null), null);
  assert.equal(rowSum(['1', '', '2', null]), 3);
  assert.equal(rowSum(['', undefined]), null);
});

test('boardSummary: 生徒数と KKTS の未チェックを教室ごとに並べる', () => {
  const b = boardFromRows('RED個別', [
    row('', { thisWeek: [{ id: 'a', item: '■再提案' }, { id: 'b', item: '■窓掲示' }] }),
    row('西海大島教室', { grades: { 中3: '17', 中2: '27' }, budget: '46', trial: '4', checks: { a: true, b: true } }),
    row('大野教室', { grades: { 中3: '19' }, checks: { a: true } }),
  ]);
  const text = boardSummary('RED個別', b);
  assert.match(text, /・大島：計 44名／予算 46名／過不足 -2／体験生 4名/);
  assert.match(text, /・大野：計 19名/);
  assert.match(text, /【KKTS 未チェック】\n・大野：■窓掲示\n・ネクスタ：■再提案、■窓掲示/);
  assert.doesNotMatch(text, /・大島：■/);
});
