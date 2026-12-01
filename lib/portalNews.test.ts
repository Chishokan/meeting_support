// 総合画面の「新着のお知らせ」（portalNews.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canPostVideo,
  isNewItem,
  jstStamp,
  jstToday,
  minutesNews,
  missingCampuses,
  monpaiNews,
  newsDate,
  numbersDue,
  numbersNews,
  preshareNews,
  showsMonpaiNews,
  sortNews,
  validateVideo,
  videoNews,
  youtubeId,
  type NewsItem,
} from './portalNews.ts';

test('jstStamp：シートの日時を日本時間にそろえる', () => {
  assert.equal(jstStamp('2026/11/30 17:06'), '2026-11-30 17:06');
  assert.equal(jstStamp('2026-11-30T17:06:00'), '2026-11-30 17:06'); // 時差なし＝日本時間
  assert.equal(jstStamp('2026-11-30T20:30:00.000Z'), '2026-12-01 05:30'); // UTC → 日本時間（日付もまたぐ）
  assert.equal(jstStamp('2026-11-30T17:06:00+09:00'), '2026-11-30 17:06');
  assert.equal(jstStamp('2026/9/3'), '2026-09-03 00:00');
  assert.equal(jstStamp('2026年9月3日 9:05'), '2026-09-03 09:05');
  assert.equal(jstStamp(''), '');
  assert.equal(jstStamp('来週'), '');
  assert.equal(jstStamp('2026-11-30T08:21:42.123456+00:00'), '2026-11-30 17:21'); // Supabase の timestamptz
});

test('jstToday：UTC の夜でも日本時間の日付', () => {
  assert.equal(jstToday(new Date('2026-11-30T15:30:00Z')), '2026-12-01');
  assert.equal(jstToday(new Date('2026-11-30T14:59:00Z')), '2026-11-30');
});

test('minutesNews：保存・更新を1件1行で出し、古いものは出さない', () => {
  const items = minutesNews(
    [
      { id: 'm1', ts: '2026-11-29T09:00:00.000Z', campus: '小中等部', user: '池田貴光', title: '11月部門会議', editedAt: '', editedBy: '' },
      { id: 'm2', ts: '2026/11/01 10:00', campus: 'RED個別', user: '福元崇恭', title: '定例', editedAt: '2026/11/28 18:00', editedBy: '亀谷新' },
      { id: 'm3', ts: '2026/11/01 10:00', campus: '高等部', user: '田﨑幸治', title: '古い会議', editedAt: '', editedBy: '' },
      { id: '', ts: '日付なし', campus: '高等部', user: '田﨑幸治', title: '読めない', editedAt: '', editedBy: '' },
    ],
    '2026-11-30',
  );
  assert.equal(items.length, 2);
  assert.equal(items[0].text, '「11月部門会議」の議事録が保存されました');
  assert.equal(items[0].at, '2026-11-29 18:00');
  assert.equal(items[0].by, '池田貴光');
  assert.equal(items[0].href, '/dashboard?minutes=m1');
  assert.equal(items[1].text, '「定例」の議事録が更新されました');
  assert.equal(items[1].at, '2026-11-28 18:00');
  assert.equal(items[1].by, '亀谷新');
});

test('preshareNews：事前共有が上がった・直したを出し、開催日時を添える', () => {
  const items = preshareNews(
    [
      { id: 'p1', ts: '2026/11/30 09:00', campus: '小中等部', user: '安東瑞輝', title: '12月部門会議', date: '2026/12/3 18:00〜19:00', editedAt: '', editedBy: '' },
      { id: 'p2', ts: '2026/11/25 09:00', campus: 'RED個別', user: '福元崇恭', title: '', date: '', editedAt: '2026/11/29 12:00', editedBy: '瀬戸山理恵' },
    ],
    '2026-11-30',
  );
  assert.equal(items[0].text, '「12月部門会議」の事前共有が上がりました');
  assert.equal(items[0].note, '開催 12/3 18:00〜19:00');
  assert.equal(items[0].href, '/dashboard?preshare=p1');
  assert.equal(items[1].text, '「（会議名なし）」の事前共有が更新されました');
  assert.equal(items[1].note, undefined);
  assert.equal(items[1].by, '瀬戸山理恵');
});

test('numbersDue：月末の3日前から月末まではその月、翌月は7日目まで前の月（過ぎています）', () => {
  assert.equal(numbersDue('2026-11-26'), null);
  assert.deepEqual(numbersDue('2026-11-27'), { period: '2026年11月分', month: 11, due: '2026-11-30', daysLeft: 3 });
  assert.equal(numbersDue('2026-11-30')?.daysLeft, 0);
  assert.deepEqual(numbersDue('2026-12-01'), { period: '2026年11月分', month: 11, due: '2026-11-30', daysLeft: -1 });
  assert.equal(numbersDue('2026-12-07')?.daysLeft, -7);
  assert.equal(numbersDue('2026-12-08'), null);
  // 年をまたぐ・2月の月末
  assert.equal(numbersDue('2027-01-03')?.period, '2026年12月分');
  assert.equal(numbersDue('2027-02-25')?.due, '2027-02-28');
  assert.equal(numbersDue('2027-02-24'), null);
  // 期限を過ぎたら出さない設定（0）
  assert.equal(numbersDue('2026-12-01', 3, 0), null);
});

test('missingCampuses：対象月・自部門で入っていない校舎だけ', () => {
  const entries = [
    { period: '2026年11月分', dept: '高等部', campus: '佐世保駅前校' },
    { period: '2026年10月分', dept: '高等部', campus: '日宇校' },
    { period: '2026年11月分', dept: '小中等部', campus: '日宇校' },
  ];
  assert.deepEqual(missingCampuses(['佐世保駅前校', '日宇校', '大野校'], entries, '高等部', '2026年11月分'), ['日宇校', '大野校']);
  assert.deepEqual(missingCampuses([], entries, 'LEC', '2026年11月分'), []);
});

test('numbersNews：未入力があれば期限の文と校舎を出し、無ければ出さない', () => {
  const due = numbersDue('2026-11-28')!;
  const item = numbersNews(due, '高等部', ['日宇校', '大野校'])!;
  assert.equal(item.text, '11月分の数値報告の入力期限は11/30です（あと2日）');
  assert.equal(item.note, '未入力：日宇校・大野校');
  assert.equal(item.href, '/numbers');
  assert.equal(item.urgent, true);
  assert.equal(numbersNews(numbersDue('2026-11-30')!, '高等部', ['大野校'])!.text, '11月分の数値報告の入力期限は今日（11/30）です');
  assert.equal(numbersNews(numbersDue('2026-12-02')!, '高等部', ['大野校'])!.text, '11月分の数値報告の入力期限（11/30）を2日過ぎています');
  assert.equal(numbersNews(due, '高等部', []), null);
});

test('sortNews：期限のお知らせが先、あとは新しい順', () => {
  const mk = (key: string, at: string, urgent = false): NewsItem => ({ key, kind: 'minutes', at, campus: '', text: key, href: '/', urgent });
  const sorted = sortNews([mk('a', '2026-11-20 10:00'), mk('b', '2026-11-29 10:00'), mk('n', '2026-11-30 23:59', true), mk('c', '2026-11-25 10:00')]);
  assert.deepEqual(sorted.map((i) => i.key), ['n', 'b', 'c', 'a']);
  assert.equal(sortNews([mk('a', '1'), mk('b', '2'), mk('c', '3')], 2).length, 2);
});

test('newsDate・isNewItem：日付の表示と NEW の印（今日・昨日）', () => {
  assert.equal(newsDate('2026-09-03 10:00'), '9/3');
  const mk = (at: string, urgent = false): NewsItem => ({ key: at, kind: 'minutes', at, campus: '', text: '', href: '/', urgent });
  assert.equal(isNewItem(mk('2026-11-30 08:00'), '2026-11-30'), true);
  assert.equal(isNewItem(mk('2026-11-29 08:00'), '2026-11-30'), true);
  assert.equal(isNewItem(mk('2026-11-28 08:00'), '2026-11-30'), false);
  assert.equal(isNewItem(mk('2026-11-30 23:59', true), '2026-11-30'), false);
});

test('monpaiNews：実績の未入力（地区ごとの件数）と、当月の計画が無い地区', () => {
  const districts = ['駅前', '大野', '広田', '日宇'];
  const items = monpaiNews(
    [
      { date: '2026-11-28', district: '大野', status: '予定', done: null }, // 未入力
      { date: '2026-12-01', district: '駅前', status: '予定', done: null }, // 未入力
      { date: '2026-12-01', district: '駅前', status: '予定', done: null }, // 未入力
      { date: '2026-12-01', district: '広田', status: '実施', done: 40 }, // 報告済み
      { date: '2026-12-02', district: '大野', status: '予定', done: null }, // 今日（まだ未入力ではない）
      { date: '2026-11-20', district: '日宇', status: '中止', done: null }, // 中止は数えない
      { date: '2026-12-10', district: '日宇', status: '中止', done: null }, // 中止だけの地区は計画なし
    ],
    districts,
    '2026-12-02',
  );
  assert.equal(items.length, 2);
  assert.equal(items[0].text, '門配の実績が未入力の回があります（3件）');
  assert.equal(items[0].note, '駅前\u00a02\u2060件・大野\u00a01\u2060件'); // 地区は学校マスタの並び。地区と件数の間で折り返さない
  assert.equal(items[0].href, '/monpai/report');
  assert.equal(items[0].flag, '未入力');
  assert.equal(items[1].text, '12月の門配計画が入っていない地区があります');
  assert.equal(items[1].note, '未入力：日宇');
  assert.equal(items[1].href, '/monpai');
  // すべて入っていれば出さない
  assert.deepEqual(monpaiNews([{ date: '2026-12-03', district: '駅前', status: '予定', done: null }], ['駅前'], '2026-12-02'), []);
});

test('showsMonpaiNews：null なら全部門、部門を並べたらその部門だけ', () => {
  assert.equal(showsMonpaiNews('高等部', null), true);
  assert.equal(showsMonpaiNews('高等部', ['小中等部']), false);
  assert.equal(showsMonpaiNews('小中等部', ['小中等部']), true);
});

test('youtubeId：YouTube の動画のURLだけを受け付ける', () => {
  const id = 'dQw4w9WgXcQ';
  for (const u of [
    `https://youtu.be/${id}`, `https://youtu.be/${id}?si=abc`, `https://www.youtube.com/watch?v=${id}&t=30s`,
    `https://m.youtube.com/watch?v=${id}`, `https://youtube.com/live/${id}?feature=share`,
    `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`, `  https://youtu.be/${id}  `,
  ]) assert.equal(youtubeId(u), id, u);
  for (const u of [
    'https://www.youtube.com/@chishokan', 'https://www.youtube.com/playlist?list=PL123', 'https://example.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)', 'youtu.be/dQw4w9WgXcQ', '',
  ]) assert.equal(youtubeId(u), '', u);
});

test('validateVideo・videoNews：入力の確認と、お知らせの形（新しいタブで YouTube）', () => {
  assert.deepEqual(validateVideo({ title: ' 11月 全体会議  ダイジェスト ', url: 'https://youtu.be/dQw4w9WgXcQ' }), {
    ok: true, value: { title: '11月 全体会議 ダイジェスト', videoId: 'dQw4w9WgXcQ' },
  });
  assert.equal(validateVideo({ title: '', url: 'https://youtu.be/dQw4w9WgXcQ' }).ok, false);
  assert.equal(validateVideo({ title: 'あ'.repeat(81), url: 'https://youtu.be/dQw4w9WgXcQ' }).ok, false);
  assert.equal(validateVideo({ title: '動画', url: 'https://example.com' }).ok, false);

  const items = videoNews(
    [
      { id: 'v1', title: '11月 全体会議 ダイジェスト', videoId: 'dQw4w9WgXcQ', postedBy: '安藤純平', createdAt: '2026-11-30T08:00:00+00:00' },
      { id: 'v2', title: '古い動画', videoId: 'dQw4w9WgXcQ', postedBy: '', createdAt: '2026-10-01T08:00:00+00:00' },
    ],
    '2026-11-30',
  );
  assert.equal(items.length, 1);
  assert.equal(items[0].text, '「11月 全体会議 ダイジェスト」の動画を公開しました');
  assert.equal(items[0].href, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(items[0].external, true);
  assert.equal(items[0].at, '2026-11-30 17:00');
});

test('canPostVideo：管理部門とロールが管理者の人だけ', () => {
  const admin = '総務・人事・支援・管理';
  assert.equal(canPostVideo({ campus: admin }, admin), true);
  assert.equal(canPostVideo({ campus: '高等部', role: 'admin' }, admin), true);
  assert.equal(canPostVideo({ campus: '高等部', role: 'staff' }, admin), false);
  assert.equal(canPostVideo(null, admin), false);
});
