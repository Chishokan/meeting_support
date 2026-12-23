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
  applyOps,
  cleanOps,
  pathLabel,
  readPath,
  rowSum,
  shortCampus,
  writePath,
  shortfall,
  type BoardRow,
} from './weeklyBoard.ts';

const row = (campus: string, data: unknown): BoardRow => ({ preshareId: 'p1', campus, data, updatedBy: '', updatedAt: '', rev: 1 });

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

// ---- 同期 ----

test('readPath / writePath: 学年・数値・メモ・☑', () => {
  let e = cleanEntry({ grades: { 中3: '17' }, budget: '46' });
  assert.equal(readPath(e, 'grades.中3'), '17');
  assert.equal(readPath(e, 'grades.中2'), '');
  assert.equal(readPath(e, 'checks.a'), '');
  assert.equal(readPath(e, 'grades.大学'), null);
  assert.equal(readPath(e, 'data'), null);
  e = writePath(e, 'grades.中3', '１８');
  e = writePath(e, 'checks.a', 'on');
  e = writePath(e, 'memo', '休会 福田');
  assert.deepEqual(e, { grades: { 中3: '18' }, budget: '46', trial: '', inquiries: '', memo: '休会 福田', checks: { a: true } });
  e = writePath(writePath(e, 'grades.中3', ''), 'checks.a', '');
  assert.deepEqual(e.grades, {});
  assert.deepEqual(e.checks, {});
});

test('applyOps: 別のセルを直した人どうしは、互いの直しを消さない', () => {
  // A さんが中3を直して保存したあと、同じ表を開いていた B さんが中2を直して保存する
  const saved = applyOps(cleanEntry({ grades: { 中3: '17', 中2: '11' } }), [{ path: 'grades.中3', value: '18', base: '17' }]).entry;
  const r = applyOps(saved, [{ path: 'grades.中2', value: '12', base: '11' }]);
  assert.deepEqual(r.entry.grades, { 中3: '18', 中2: '12' });
  assert.deepEqual(r.conflicts, []);
});

test('applyOps: 同じセルを先に変えられていたら、上書きせずに競合を返す', () => {
  const saved = cleanEntry({ grades: { 中3: '18' }, checks: { a: true } });
  const r = applyOps(saved, [
    { path: 'grades.中3', value: '16', base: '17' }, // 17 を見て 16 にしたが、もう 18 になっている
    { path: 'checks.a', value: 'on', base: '' }, // 同じ☑を付けた（同じ値）なら競合にしない
    { path: 'budget', value: '46', base: '' },
  ]);
  assert.deepEqual(r.conflicts, [{ path: 'grades.中3', mine: '16', theirs: '18' }]);
  assert.equal(r.entry.grades['中3'], '18');
  assert.equal(r.entry.budget, '46');
  assert.deepEqual(r.applied.map((o) => o.path), ['checks.a', 'budget']);
});

test('applyOps: 入力の揺れ（全角）は同じ値とみなす', () => {
  const r = applyOps(cleanEntry({ grades: { 中3: '17' } }), [{ path: 'grades.中3', value: '18', base: '１７' }]);
  assert.deepEqual(r.conflicts, []);
  assert.equal(r.entry.grades['中3'], '18');
});

test('cleanOps: 知らないセルは落とす', () => {
  assert.deepEqual(cleanOps([{ path: 'grades.中3', value: '1', base: '' }, { path: '__proto__', value: 'x' }, 'x']), [
    { path: 'grades.中3', value: '1', base: '' },
  ]);
  assert.deepEqual(cleanOps('x'), []);
});

test('pathLabel: 競合のセルの名前', () => {
  const shared = { thisWeek: [{ id: 'a', target: '中学生', group: '①成果共有', item: '■UP/DOWN TEL' }], nextWeek: [] };
  assert.equal(pathLabel('grades.中3', shared), '中3');
  assert.equal(pathLabel('budget', shared), '予算');
  assert.equal(pathLabel('checks.a', shared), 'KKTS ■UP/DOWN TEL');
});

// ---- はじめの値 ----
import { startingBoards } from './weeklyBoard.ts';
import { seedWeeks } from './weeklyBoardSeed.ts';

test('seedWeeks: スプレッドシートの 12/8 の表を写している', () => {
  const w = seedWeeks('RED個別');
  assert.deepEqual(w.map((x) => x.day), ['2026-12-01', '2026-12-08']);
  const b = w[1].board;
  assert.equal(campusTotal(b.campuses['西海大島教室']), 46);
  assert.equal(campusTotal(b.campuses['広田教室']), 77);
  assert.equal(shortfall(b.campuses['ネクスタ']), -5);
  assert.equal(b.campuses['大野教室'].inquiries, '4');
  assert.equal(b.campuses['京町教室'].inquiries, '');
  assert.match(b.campuses['京町教室'].memo, /清水・横石・朝長/);
  assert.equal(b.shared.thisWeek.length, 9);
  // 大野教室は 6 項目に☑（12/8 のタブ）
  assert.equal(Object.keys(b.campuses['大野教室'].checks).length, 6);
  assert.equal(Object.keys(b.campuses['西海大島教室'].checks).length, 0);
  assert.deepEqual(seedWeeks('小中等部'), []);
});

test('startingBoards: 同じ週の写した表はそのまま（☑も）。前の週は写した前の週', () => {
  const seeds = seedWeeks('RED個別');
  const r = startingBoards(null, seeds, '2026-12-08');
  assert.equal(r.init, seeds[1].board);
  assert.equal(r.prev, seeds[0].board);
});

test('startingBoards: 次の週は、保存した表が無ければ写した表から引き継ぐ（☑は外す）', () => {
  const seeds = seedWeeks('RED個別');
  const r = startingBoards(null, seeds, '2026-12-15');
  assert.equal(r.prev, seeds[1].board);
  assert.equal(r.init?.campuses['西海大島教室'].grades['中3'], '18');
  assert.deepEqual(r.init?.campuses['大野教室'].checks, {});
  assert.equal(r.init?.shared.thisWeek[0].id, seeds[1].board.shared.nextWeek[0].id);
});

test('startingBoards: アプリに保存した前の週のほうが新しければ、そちらを使う', () => {
  const seeds = seedWeeks('RED個別');
  const saved = { day: '2026-12-15', board: boardFromRows('RED個別', [row('大野教室', { grades: { 中3: '25' } })]) };
  const r = startingBoards(saved, seeds, '2026-12-22');
  assert.equal(r.prev, saved.board);
  assert.equal(r.init?.campuses['大野教室'].grades['中3'], '25');
  // 写した週の表より古い保存なら、写した表を使う
  const old = { day: '2026-11-24', board: saved.board };
  assert.equal(startingBoards(old, seeds, '2026-12-15').prev, seeds[1].board);
  // 写した表の無い部門・何も無いとき
  assert.deepEqual(startingBoards(null, [], '2026-12-15'), { prev: null, init: null });
});

// ---- 数値報告の生徒数のはじめの値 ----
import { latestStudents } from './weeklyBoard.ts';

test('latestStudents: 教室ごとに、月末までの会議でいちばん新しい人数を選ぶ', () => {
  const seeds = seedWeeks('RED個別');
  const rows = [
    { campus: '大野教室', day: '2027-01-05', data: { grades: { 中3: '40' } } },
    { campus: '大野教室', day: '2026-12-15', data: { grades: { 中3: '25', 中2: '3' } } },
    { campus: '大野教室', day: '2026-12-22', data: { grades: { 中3: '26', 中2: '3' }, budget: '36' } },
    { campus: '京町教室', day: '2026-12-22', data: { grades: {}, memo: '人数はまだ' } },
    { campus: '日野教室', day: '', data: { grades: { 中3: '9' } } },
    { campus: '佐々教室', day: '2026-12-07', data: { grades: { 中3: '12' } } },
  ];
  const r = latestStudents('RED個別', rows, seeds, '2026-12-31');
  assert.deepEqual(r['大野教室'], { day: '2026-12-22', grades: { 中3: '26', 中2: '3' }, total: 29, budget: '36' });
  // 人数の無い行・開催日の読めない行は使わず、写した週（12/8）に戻る
  assert.equal(r['京町教室'].day, '2026-12-08');
  assert.equal(r['日野教室'].day, '2026-12-08');
  // 写した週と同じ週に保存した表があれば、保存したほう
  assert.deepEqual([r['佐々教室'].day, r['佐々教室'].total], ['2026-12-07', 12]);
  assert.equal(r['西海大島教室'].total, 46);
  assert.equal(r['西海大島教室'].budget, '48');
  // 予算が空欄の表なら、予算は空（前の週の予算は使わない）
  assert.equal(r['佐々教室'].budget, '');
  // 月末より後の会議は使わない。表が無い月・部門は空
  assert.deepEqual(latestStudents('RED個別', rows, seeds, '2026-11-30'), {});
  assert.deepEqual(latestStudents('小中等部', rows, [], '2026-12-31'), {});
});
