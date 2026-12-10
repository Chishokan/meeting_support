// 月間スケジュール一覧のスプレッドシートの読み取り（scheduleSheet.ts）のテスト。  npm test
// セルの書き方は、2026年12月・2027年1月のタブの実際の値から写している。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMonthSheet, parseSchedule, sheetDepts, sheetEventsOn } from './scheduleSheet.ts';

function sheet(name: string, ndays: number, rows: [string, Record<number, string>][]): { name: string; values: string[][] } {
  const values: string[][] = [
    [`${name} 月間スケジュール一覧（日付横 × 部門縦）`],
    ['凡例： ■講習 ●模試・テスト …'],
    ['※このブックに数式はありません。'],
    ['部門 ＼ 日付', ...Array.from({ length: ndays }, (_, i) => String(i + 1))],
    ['曜日', '火', '水'],
    ['週', '第1週', '第1週'],
  ];
  for (const [dept, cells] of rows) {
    const r = [dept, ...Array.from({ length: ndays }, () => '')];
    for (const [d, text] of Object.entries(cells)) r[Number(d)] = text;
    values.push(r);
  }
  values.push(['件数（日別）', '1', '2']);
  values.push(['このあとは読まない', '◆無視される']);
  return { name, values };
}

const dec = sheet('2026年12月', 31, [
  ['学校暦・共通', {}],
  ['中等部', {
    6: '▲高専過去問解説会 20名 C教室 9:00〜17:00 佐世保駅前校',
    26: '■中3冬期①\n▲中1・2、北中課題完成\n・おはよう勉強会（冬期） 6:00〜7:00 Zoom（〜1/8、12/30〜1/3はなし）\n★冬期外部生 本人OK・保護者OK（〜12/29）（各校）',
    31: '■冬期休業〔要確認〕',
  }],
  ['高等部', { 20: '●第4回 共通テスト本番レベル模試（長崎県立大実施）' }],
  ['RED', {}],
  ['広報', { 4: '★高専攻略講座 一般生申込締切\n★MCスライド⑦⑧ 納品（安藤）' }],
  ['開発', { 18: '・門配スタッフのログイン統合 本番反映【統合計画 第4段階】' }],
]);

test('parseMonthSheet：セルの1行が1予定。記号で区分、〔要確認〕で状態、時刻を拾う', () => {
  const ev = parseMonthSheet(dec.name, dec.values);
  assert.equal(ev.length, 10); // 中等部6・高等部1・広報2・開発1
  const kosen = ev.find((e) => e.name.startsWith('高専過去問解説会'))!;
  assert.deepEqual(
    { dept: kosen.dept, kind: kosen.kind, mark: kosen.mark, start: kosen.start, end: kosen.end, time: kosen.time, status: kosen.status, source: kosen.source },
    { dept: '中等部', kind: '特訓・講座', mark: '▲', start: '2026-12-06', end: '2026-12-06', time: '9:00〜17:00', status: '確定', source: '2026年12月' },
  );
  assert.equal(kosen.name, '高専過去問解説会 20名 C教室 9:00〜17:00 佐世保駅前校'); // 名称は書かれたとおり（記号だけ外す）
  const on26 = ev.filter((e) => e.start === '2026-12-26').map((e) => [e.kind, e.time]);
  assert.deepEqual(on26, [['講習', ''], ['特訓・講座', ''], ['その他', '6:00〜7:00'], ['デッドライン', '']]);
  const kyugyo = ev.find((e) => e.name === '冬期休業')!;
  assert.equal(kyugyo.status, '要確認');
  assert.equal(kyugyo.start, '2026-12-31');
  assert.deepEqual(ev.filter((e) => e.dept === '広報').map((e) => e.name), ['高専攻略講座 一般生申込締切', 'MCスライド⑦⑧ 納品（安藤）']);
  assert.equal(ev.find((e) => e.dept === '開発')!.kind, 'その他'); // 開発は記号「・」
  assert.ok(!ev.some((e) => e.name === '無視される')); // 「件数（日別）」の行で終わる
});

test('parseMonthSheet：記号の無い行は「その他」、月のタブでない名前は読まない', () => {
  const s = sheet('2027年1月', 31, [['人事', { 5: '新人研修（全体）' }]]);
  const ev = parseMonthSheet(s.name, s.values);
  assert.deepEqual(ev.map((e) => [e.dept, e.kind, e.mark, e.start]), [['人事', 'その他', '・', '2027-01-05']]);
  assert.deepEqual(parseMonthSheet('マスタ', s.values), []);
  assert.deepEqual(parseMonthSheet('2027年1月', [['見出しなし']]), []);
});

test('parseSchedule・sheetDepts・sheetEventsOn：全部の月を日付順に、部門は決まった並び', () => {
  const jan = sheet('2027年1月', 31, [['県中', { 10: '◆県中入試' }], ['人事', { 5: '新人研修' }], ['行事', { 1: '・新年のあいさつ' }]]);
  const all = parseSchedule([jan, dec]);
  assert.equal(all[0].start, '2026-12-04');
  assert.equal(all[all.length - 1].start, '2027-01-10');
  assert.deepEqual(sheetDepts(all), ['中等部', '県中', '高等部', '人事', '行事', '広報', '開発']);
  assert.deepEqual(sheetDepts([{ ...all[0], dept: '新しい部門' }, { ...all[1], dept: '中等部' }]), ['中等部', '新しい部門']); // 知らない部門は後ろ
  assert.deepEqual(sheetEventsOn(all, '2026-12-20').map((e) => e.dept), ['高等部']);
  assert.deepEqual(sheetEventsOn(all, '2026-12-21'), []);
});
