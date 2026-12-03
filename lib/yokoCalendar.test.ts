// ダッシュボードの要項のカレンダー・予定リスト（yokoCalendar.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  addMonths,
  agendaWeeks,
  dayLabel,
  deptsOf,
  eventsOn,
  fieldLine,
  firstEventDay,
  mergeSpans,
  monthLabel,
  monthRange,
  monthWeeks,
  parseTimes,
  scheduleSpans,
  timeOn,
  weekStartOf,
  type CalCardInput,
} from './yokoCalendar.ts';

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

test('fieldLine：講座の「時間：」「会場：」の行', () => {
  const text = '- 形式：全9日程\n- 日程：2026年12月26日（土）\n- 時間：9:00〜11:50\n- 会場：佐世保駅前校 ';
  assert.equal(fieldLine(text, '時間'), '9:00〜11:50');
  assert.equal(fieldLine(text, '会場'), '佐世保駅前校');
  assert.equal(fieldLine(text, '内容'), '');
});

test('parseTimes・timeOn：ふだんの時間と、日ごとに違う時間', () => {
  const spans = [{ start: '2026-12-26', end: '2026-12-29' }, { start: '2027-01-04', end: '2027-01-08' }];
  const raw = '来校・オンラインとも9:00〜11:50（1月8日（金）の⑨は17:30～19:40予定）';
  assert.deepEqual(parseTimes(raw, spans), { def: '9:00〜11:50', byDate: { '2027-01-08': '17:30〜19:40' } });
  assert.equal(timeOn(raw, spans, '2026-12-26'), '9:00〜11:50');
  assert.equal(timeOn(raw, spans, '2027-01-08'), '17:30〜19:40');

  const two = [{ start: '2026-12-30', end: '2026-12-30' }, { start: '2027-01-03', end: '2027-01-03' }];
  const raw2 = '12月30日は9:00〜15:20／1月3日は9:00〜11:50';
  assert.equal(timeOn(raw2, two, '2026-12-30'), '9:00〜15:20');
  assert.equal(timeOn(raw2, two, '2027-01-03'), '9:00〜11:50'); // 1月3日は期間の中の年（2027年）

  assert.equal(timeOn('9:45〜15:30', two, '2026-12-30'), '9:45〜15:30');
  assert.equal(timeOn('６：００〜７：００', two, '2026-12-30'), '6:00〜7:00'); // 全角の数字
  assert.equal(timeOn('18:00〜', two, '2026-12-30'), '18:00〜');
  assert.equal(timeOn('校舎によって実施時間が異なりますので、詳しくはお問い合わせください。', two, '2026-12-30'), '');
  assert.equal(timeOn('', two, '2026-12-30'), '');
});

test('日付・月の計算', () => {
  assert.equal(weekStartOf('2026-12-02'), '2026-11-30'); // 水曜 → その週の月曜
  assert.equal(weekStartOf('2026-12-06'), '2026-11-30'); // 日曜は週の終わり
  assert.deepEqual(dayLabel('2026-12-02'), { md: '12/2', dow: '水', dowIndex: 3 });
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2027-01', -1), '2026-12');
  assert.equal(monthLabel('2027-01'), '2027年1月');
  const weeks = monthWeeks('2026-12');
  assert.equal(weeks.length, 5);
  assert.equal(weeks[0][0], '2026-11-30'); // 月曜はじまり。前の月の日も入る
  assert.equal(weeks[4][6], '2027-01-03');
  assert.equal(monthWeeks('2027-02').length, 4); // 2027年2月は月曜はじまりでちょうど4週
});

const card = (over: Partial<CalCardInput>): CalCardInput => ({
  file: 'f', title: '要項', grades: '中3', period: '', dept: '中等部', items: [], wholeFees: [], ...over,
});

const cards: CalCardInput[] = [
  card({
    file: 'a', dept: '中等部',
    items: [
      { name: 'STEP03', when: '11/7〜12/12', startYmd: '2026-11-07', fees: [{ audience: '塾生', text: '0円' }], spans: [{ start: '2026-12-05', end: '2026-12-05' }, { start: '2026-12-12', end: '2026-12-12' }], time: '18:00〜20:00' },
      { name: '冬期講習', when: '12/26〜12/29', startYmd: '2026-12-26', fees: [], spans: [{ start: '2026-12-26', end: '2026-12-29' }], time: '9:45〜15:30' },
    ],
  }),
  card({
    file: 'b', dept: '県中対策', title: '県中',
    items: [
      { name: 'ファイナル', when: '12/26〜1/8', startYmd: '2026-12-26', fees: [], spans: [{ start: '2026-12-26', end: '2026-12-29' }], time: '9:00〜11:50' },
      { name: '未定の講座', when: '未定', startYmd: null, fees: [], spans: [] },
    ],
  }),
  card({ file: 'c', dept: '', title: '内訳なし', period: '12/1〜12/3', startYmd: '2026-12-01', endYmd: '2026-12-03' }),
];

test('eventsOn：その日の講座を時間の早い順に（内訳の無い要項は要項全体の期間）', () => {
  const ev = eventsOn(cards, '2026-12-26');
  assert.deepEqual(ev.map((e) => [e.item.name, e.time]), [['ファイナル', '9:00〜11:50'], ['冬期講習', '9:45〜15:30']]);
  assert.deepEqual(eventsOn(cards, '2026-12-02').map((e) => e.item.name), ['内訳なし']);
  assert.deepEqual(eventsOn(cards, '2026-12-04'), []);
  assert.equal(firstEventDay(cards, '2026-12-04'), '2026-12-05');
  assert.equal(firstEventDay(cards, '2027-01-01', 30), null);
});

test('monthRange：今月から、いちばん遅い講座の月まで（上限あり）', () => {
  assert.deepEqual(monthRange(cards, '2026-12-02'), { first: '2026-12', last: '2026-12' });
  const long = [card({ items: [{ name: 'x', when: '', startYmd: null, fees: [], spans: [{ start: '2027-09-01', end: '2027-09-01' }] }] })];
  assert.deepEqual(monthRange(long, '2026-12-02'), { first: '2026-12', last: '2027-05' }); // 6か月まで
});

test('agendaWeeks：今日から先の回を週ごとに。続いた日は1行、部門と言葉で絞れる', () => {
  const weeks = agendaWeeks(cards, '2026-12-02');
  assert.deepEqual(weeks.map((w) => [w.label, w.range]), [['今週', '11/30〜12/6'], ['来週', '12/7〜12/13'], ['3週間後', '12/21〜12/27']]);
  assert.deepEqual(weeks[0].rows.map((r) => [r.item.name, r.date, r.ongoing, r.time]), [
    ['内訳なし', '12/1〜12/3', true, ''], // 今日より前から続いている回は今日の行に
    ['STEP03', '12/5（土）', false, '18:00〜20:00'],
  ]);
  assert.deepEqual(weeks[2].rows.map((r) => [r.item.name, r.date]), [['ファイナル', '12/26〜12/29'], ['冬期講習', '12/26〜12/29']]);
  assert.deepEqual(agendaWeeks(cards, '2026-12-02', { dept: '県中対策' }).flatMap((w) => w.rows.map((r) => r.item.name)), ['ファイナル']);
  assert.deepEqual(agendaWeeks(cards, '2026-12-02', { dept: 'その他' }).flatMap((w) => w.rows.map((r) => r.item.name)), ['内訳なし']);
  assert.deepEqual(agendaWeeks(cards, '2026-12-02', { q: '冬期' }).flatMap((w) => w.rows.map((r) => r.item.name)), ['冬期講習']);
  assert.deepEqual(agendaWeeks(cards, '2027-01-01'), []); // 先の予定が無ければ空
});

test('deptsOf：部門の一覧（無い要項は「その他」）', () => {
  assert.deepEqual(deptsOf(cards), ['中等部', '県中対策', 'その他']);
});
