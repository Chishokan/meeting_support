// ダッシュボードの要項の週カレンダー（yokoWeek.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  barDateLabel,
  dayLabel,
  layoutWeek,
  maxWeekOffset,
  mergeSpans,
  packLanes,
  scheduleSpans,
  weekDays,
  weekRangeLabel,
  weekStartOf,
  type WeekCardInput,
  type WeekRow,
} from './yokoWeek.ts';

test('scheduleSpans：「〜」は期間、「・」は別々の日', () => {
  assert.deepEqual(scheduleSpans('- 日程：2026年9月12日（土）〜10月17日（土）　毎週土曜'), [
    { start: '2026-09-12', end: '2026-10-17' },
  ]);
  assert.deepEqual(scheduleSpans('日程：2026年12月6日（土）・12月13日（土）'), [
    { start: '2026-12-06', end: '2026-12-06' },
    { start: '2026-12-13', end: '2026-12-13' },
  ]);
  assert.deepEqual(scheduleSpans('日程：12月26日〜12月28日、1月4日〜1月6日', 2026), [
    { start: '2026-12-26', end: '2026-12-28' },
    { start: '2027-01-04', end: '2027-01-06' }, // 12月→1月で年を繰り上げる
  ]);
  assert.deepEqual(scheduleSpans('日程：2026年12月26日（土）〜1月8日（金）'), [{ start: '2026-12-26', end: '2027-01-08' }]);
  // 続いている日（土・日）は1本にまとめる
  assert.deepEqual(scheduleSpans('日程：2026年12月5日（土）・12月6日（日）'), [{ start: '2026-12-05', end: '2026-12-06' }]);
  // 「日程：」の行だけを見る。年の無い行は fallbackYear
  assert.deepEqual(scheduleSpans('- 形式：全6日程　9月1日〜\n- 日程：10月18日（日）', 2026), [{ start: '2026-10-18', end: '2026-10-18' }]);
  assert.deepEqual(scheduleSpans('日程：未定'), []);
});

test('mergeSpans：重なり・続きをまとめる', () => {
  assert.deepEqual(
    mergeSpans([
      { start: '2026-12-10', end: '2026-12-12' },
      { start: '2026-12-01', end: '2026-12-05' },
      { start: '2026-12-04', end: '2026-12-06' },
      { start: '2026-12-13', end: '2026-12-13' },
    ]),
    [{ start: '2026-12-01', end: '2026-12-06' }, { start: '2026-12-10', end: '2026-12-13' }],
  );
});

test('週の計算：月曜はじまり・見出し', () => {
  assert.equal(weekStartOf('2026-12-02'), '2026-11-30'); // 水曜 → その週の月曜
  assert.equal(weekStartOf('2026-12-06'), '2026-11-30'); // 日曜は週の終わり
  assert.equal(weekStartOf('2026-11-30'), '2026-11-30');
  assert.equal(weekStartOf('2026-12-06', 0), '2026-12-06'); // 日曜はじまりにしたとき
  assert.deepEqual(weekDays('2026-12-28').slice(-2), ['2027-01-02', '2027-01-03']);
  assert.deepEqual(dayLabel('2026-12-02'), { md: '12/2', dow: '水', dowIndex: 3 });
  assert.equal(weekRangeLabel('2026-11-30'), '11/30（月）〜12/6（日）');
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
});

const card = (over: Partial<WeekCardInput>): WeekCardInput => ({
  file: 'f', title: '要項', fullTitle: '要項', grades: '中3', period: '', kind: '実施中', daysUntilStart: null,
  items: [], wholeFees: [], ...over,
});

test('layoutWeek：その週にかかる講座を帯にする（はみ出し・状態・未定）', () => {
  const groups = layoutWeek(
    [
      card({
        file: 'a',
        items: [
          { name: 'STEP03', when: '11/7〜12/12', startYmd: '2026-11-07', fees: [{ audience: '塾生', text: '0円' }], spans: [{ start: '2026-11-07', end: '2026-12-12' }] },
          { name: '前の講座', when: '9/12〜10/17', startYmd: '2026-09-12', fees: [], spans: [{ start: '2026-09-12', end: '2026-10-17' }] },
          { name: '未定の講座', when: '未定', startYmd: null, fees: [], spans: [] },
        ],
      }),
      card({
        file: 'b',
        kind: '開始間近',
        items: [
          { name: '高専攻略講座', when: '12/6', startYmd: '2026-12-06', fees: [], spans: [{ start: '2026-12-06', end: '2026-12-06' }] },
          { name: '月曜の回', when: '11/30', startYmd: '2026-11-30', fees: [], spans: [{ start: '2026-11-30', end: '2026-11-30' }] },
        ],
      }),
      card({ file: 'c', items: [{ name: '来年', when: '1/10', startYmd: '2027-01-10', fees: [], spans: [{ start: '2027-01-10', end: '2027-01-10' }] }] }),
    ],
    '2026-11-30',
    '2026-12-02',
  );
  assert.deepEqual(groups.map((g) => g.card.file), ['a', 'b']); // この週に日程の無い要項は出さない
  const a = groups[0];
  assert.equal(a.rows.length, 1);
  assert.equal(a.undated, 1);
  assert.deepEqual(a.rows[0].bars, [{ from: 0, to: 6, cutStart: true, cutEnd: true, state: 'now' }]);
  const b = groups[1];
  assert.deepEqual(b.rows.map((r) => r.name), ['月曜の回', '高専攻略講座']); // 週の中で早い順
  assert.deepEqual(b.rows[0].bars[0], { from: 0, to: 0, cutStart: false, cutEnd: false, state: 'done' });
  assert.deepEqual(b.rows[1].bars[0], { from: 6, to: 6, cutStart: false, cutEnd: false, state: 'soon' });
});

test('layoutWeek：講座の内訳が無い要項は要項全体の期間、spans の無い古いデータは開始日だけ', () => {
  const groups = layoutWeek(
    [
      card({ file: 'x', title: '冬期講習', period: '12/1〜12/3', startYmd: '2026-12-01', endYmd: '2026-12-03' }),
      card({ file: 'y', items: [{ name: '古い', when: '12/4', startYmd: '2026-12-04', fees: [] }] }),
    ],
    '2026-11-30',
    '2026-12-02',
  );
  assert.equal(groups[0].rows[0].name, '冬期講習');
  assert.deepEqual(groups[0].rows[0].bars[0], { from: 1, to: 3, cutStart: false, cutEnd: false, state: 'now' });
  assert.deepEqual(groups[1].rows[0].bars[0], { from: 4, to: 4, cutStart: false, cutEnd: false, state: 'soon' });
});

test('maxWeekOffset：いちばん遅い講座の週まで（上限あり）', () => {
  const c = card({ items: [{ name: 'x', when: '', startYmd: null, fees: [], spans: [{ start: '2026-12-20', end: '2027-01-11' }] }] });
  assert.equal(maxWeekOffset([c], '2026-12-02'), 6); // 11/30 の週 → 1/11 の週（1/5〜1/11）
  assert.equal(maxWeekOffset([c], '2026-12-02', 3), 3);
  assert.equal(maxWeekOffset([], '2026-12-02'), 0);
});

test('packLanes：日が重ならない講座は同じ段に詰める', () => {
  const row = (name: string, from: number, to: number): WeekRow => ({
    name, when: '', fees: [], state: 'soon', bars: [{ from, to, cutStart: false, cutEnd: false, state: 'soon' }],
  });
  const lanes = packLanes([row('月', 0, 0), row('月〜水', 0, 2), row('土', 5, 5), row('日', 6, 6), row('水〜日', 2, 6)]);
  assert.deepEqual(lanes.map((l) => l.map((r) => r.name)), [['月', '土', '日'], ['月〜水'], ['水〜日']]);
});

test('barDateLabel：帯の日付', () => {
  const b = (from: number, to: number) => ({ from, to, cutStart: false, cutEnd: false, state: 'now' as const });
  assert.equal(barDateLabel('2026-11-30', b(5, 5)), '12/5（土）');
  assert.equal(barDateLabel('2026-12-28', b(0, 1)), '12/28〜12/29');
});
