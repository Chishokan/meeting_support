// 部門会議の事前共有（deptMinutesPreshare.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  agendaPreview,
  canDeletePreshare,
  buildNextAgenda,
  currentAgendaOf,
  meetingDay,
  repeatsAgenda,
  nextMeetingDate,
  metaKey,
  missingForPreshare,
  shortDate,
  upcomingPreshares,
  whenLabel,
  type PreshareRow,
} from './deptMinutesPreshare.ts';

let seq = 0;
function row(p: Partial<PreshareRow>): PreshareRow {
  return {
    id: String(++seq), ts: '2026/10/14 09:00', campus: '小中等部', user: '直江',
    title: '定例会議', date: '', place: '', attendees: '', agenda: '1. 9月度 実績報告',
    editedAt: '', editedBy: '', minutesId: '', ...p,
  };
}

test('meetingDay: 年のある書き方はそのまま読む', () => {
  assert.equal(meetingDay('2026/9/10 18:00〜19:00', ''), '2026-09-10');
  assert.equal(meetingDay('2026-10-01', ''), '2026-10-01');
  assert.equal(meetingDay('2026年10月14日（水）18時', ''), '2026-10-14');
});

test('meetingDay: 年を省いたら事前共有した日の年。半年以上前になるなら翌年', () => {
  assert.equal(meetingDay('10/20 18:00', '2026/10/14 09:00'), '2026-10-20');
  assert.equal(meetingDay('10月20日', '2026-10-14T09:00:00'), '2026-10-20');
  // 年末に翌年1月の会議を共有した
  assert.equal(meetingDay('1/8 10:00', '2026/12/25 15:00'), '2027-01-08');
  // 共有が会議の少しあと（日付を後から入れ直した）なら同じ年のまま
  assert.equal(meetingDay('10/10', '2026/10/14 09:00'), '2026-10-10');
});

test('meetingDay: 読めない・あり得ない日付は空', () => {
  assert.equal(meetingDay('来週火曜 18:00', '2026/10/14 09:00'), '');
  assert.equal(meetingDay('2026/2/30', ''), '');
  assert.equal(meetingDay('10/20', ''), '');
});

test('missingForPreshare: 会議名・開催日時・議題が無ければ名前を返す', () => {
  const meta = { title: ' ', date: '2026/10/14', place: '', attendees: '', agenda: '' };
  assert.deepEqual(missingForPreshare(meta), ['会議名', '予定していた議題・レジュメ']);
  assert.deepEqual(missingForPreshare({ ...meta, title: '定例', agenda: '議題' }), []);
});

test('metaKey: 前後の空白だけの違いは同じとみなす', () => {
  const a = { title: '定例', date: '2026/10/14', place: '', attendees: '', agenda: '議題' };
  assert.equal(metaKey(a), metaKey({ ...a, title: ' 定例 ', agenda: '議題\n' }));
  assert.notEqual(metaKey(a), metaKey({ ...a, place: '本部' }));
});

test('upcomingPreshares: 議事録を保存した会議と、日の過ぎた会議は外す', () => {
  const today = '2026-10-14';
  const views = upcomingPreshares(
    [
      row({ title: '保存済み', date: '2026/10/14', minutesId: 'm1' }),
      row({ title: '3日前', date: '2026/10/11' }),
      row({ title: '4日前', date: '2026/10/10' }),
      row({ title: '今日', date: '2026/10/14' }),
    ],
    today,
  );
  assert.deepEqual(views.map((v) => v.row.title), ['今日', '3日前']);
});

test('upcomingPreshares: 今日 → 明日以降（近い順）→ 過ぎたもの（新しい順）。同じ日は開始時刻の順', () => {
  const views = upcomingPreshares(
    [
      row({ title: '昨日', date: '2026/10/13' }),
      row({ title: '来週', date: '2026/10/21' }),
      row({ title: '今日18時', date: '2026/10/14 18:00〜19:00' }),
      row({ title: '一昨日', date: '2026/10/12' }),
      row({ title: '明日', date: '10/15' }),
      row({ title: '今日10時', date: '2026/10/14 10:00〜' }),
    ],
    '2026-10-14',
  );
  assert.deepEqual(views.map((v) => v.row.title), ['今日10時', '今日18時', '明日', '来週', '昨日', '一昨日']);
  assert.deepEqual(views.map((v) => whenLabel(v)), ['今日', '今日', '明日', '7日後', '昨日', '2日前']);
});

test('upcomingPreshares: 開催日を読めないときは事前共有した日で並べ、「今日」などの印は付けない', () => {
  const [v] = upcomingPreshares([row({ date: '来週火曜', ts: '2026/10/14 09:00' })], '2026-10-14');
  assert.equal(v.day, '2026-10-14');
  assert.equal(v.dated, false);
  assert.equal(whenLabel(v), '');
});

test('shortDate: 先頭の年だけを落とす', () => {
  assert.equal(shortDate('2026/9/10 18:00〜19:00'), '9/10 18:00〜19:00');
  assert.equal(shortDate('2026年10月14日'), '10月14日');
  assert.equal(shortDate('10/14 18:00'), '10/14 18:00');
});

test('nextMeetingDate: 「■ 次回会議」から日時を読む。要確認・日付なしは空', () => {
  assert.equal(nextMeetingDate('・日時：10/21（火）18:00〜\n・持ち越す議題：料金改定'), '10/21（火）18:00〜');
  assert.equal(nextMeetingDate('次回日時：2026/11/4 18:00'), '2026/11/4 18:00');
  assert.equal(nextMeetingDate('・日時：【要確認】 10/21 か 10/28'), '');
  assert.equal(nextMeetingDate('・日時：【要確認】\n・準備事項：見積もり'), '');
});

test('buildNextAgenda: 未実施の議題・決定事項・継続審議・ToDo・持ち越しを引き継ぐ', () => {
  const agenda = buildNextAgenda({
    title: '小中等部 定例会議',
    date: '2026/10/14 18:00〜19:00',
    agenda: '1. 9月度 実績報告（予定どおり）\n2. 中間テスト対策について（予定どおり）\n3. 冬期講習の募集（未実施）',
    decisions: [
      { title: '冬期講習の募集開始', owner: '池田', due: '10/31' },
      { title: 'バスの時刻変更', owner: '', due: '' },
    ],
    pending: '・料金改定：情報不足のため次回へ。経理に試算を依頼\n該当なし',
    todos: '- [ ] 試算の依頼 ／ 担当：安東 ／ 期限：\n- [x] チラシの発注 ／ 担当：山中 ／ 期限：10/10\n- [ ] （内容） ／ 担当： ／ 期限：',
    next: '・日時：10/21 18:00〜\n・持ち越す議題：料金改定\n・準備事項：【要確認】',
  });
  assert.equal(
    agenda,
    [
      '【前回（10/14 18:00〜19:00 小中等部 定例会議）からの引き継ぎ】',
      '1. 前回話し合えなかった議題',
      '   ・冬期講習の募集',
      '2. 前回の決定事項の進捗確認',
      '   ・冬期講習の募集開始（担当：池田／期限：10/31）',
      '   ・バスの時刻変更',
      '3. 継続審議・保留',
      '   ・料金改定：情報不足のため次回へ。経理に試算を依頼',
      '4. ToDo の確認',
      '   ・試算の依頼／担当：安東',
      '5. 前回決めた持ち越し・準備事項',
      '   ・持ち越す議題：料金改定',
      '',
      '【今回の議題】',
      '',
    ].join('\n'),
  );
});

test('buildNextAgenda: 引き継ぐものが無ければそう書く', () => {
  const agenda = buildNextAgenda({
    title: '定例', date: '', agenda: '1. 報告（予定どおり）', decisions: [], pending: '該当なし', todos: '- [ ] （内容） ／ 担当： ／ 期限：', next: '【要確認】',
  });
  assert.equal(agenda, '【前回（定例）からの引き継ぎ】\n引き継ぐ項目はありませんでした。\n\n【今回の議題】\n');
});

test('buildNextAgenda: 決定事項の内容と前回の議事録へのリンクを添える', () => {
  const agenda = buildNextAgenda({
    title: 'RED週礼', date: '2026/12/1 13:00', agenda: '', pending: '', todos: '', next: '',
    minutesId: 'm 1',
    decisions: [
      { title: 'アイスブレイクを変更', owner: '冨田翔太', due: '【要確認】', detail: 'ボンディングゲームで実施する。', reason: '昨年度は学力差が出たため。' },
      { title: '件名と同じ', owner: '', due: '', detail: '件名と同じ' },
      { title: '内容なし', owner: '【要確認】', due: '', detail: '【要確認】', reason: '【要確認】' },
    ],
  });
  assert.equal(
    agenda,
    [
      '【前回（12/1 13:00 RED週礼）からの引き継ぎ】',
      '前回の議事録：/dashboard?minutes=m%201',
      '1. 前回の決定事項の進捗確認',
      '   ・アイスブレイクを変更（担当：冨田翔太）',
      '      内容：ボンディングゲームで実施する。',
      '      理由・背景：昨年度は学力差が出たため。',
      '   ・件名と同じ',
      '   ・内容なし',
      '',
      '【今回の議題】',
      '',
    ].join('\n'),
  );
  // 内容の行は引き継ぎの件数に数えない
  assert.deepEqual(agendaPreview(agenda), ['前回からの引き継ぎ 3件']);
});

test('buildNextAgenda: 前回の議題を「今回の議題」に写す（前回の引き継ぎ部分は写さない）', () => {
  const prev = '【前回（11/24 RED週礼）からの引き継ぎ】\n1. ToDo の確認\n   ・古いToDo\n\n【今回の議題】\n①今週の生徒数増減確認\n②KKTSチェック\n③カンヅメ合宿AAR https://docs.google.com/document/d/x/edit\n';
  const agenda = buildNextAgenda({
    title: 'RED週礼', date: '12/1', agenda: '', decisions: [], pending: '', todos: '- [ ] 新しいToDo ／ 担当：亀谷新', next: '',
    repeatAgenda: prev,
  });
  assert.equal(
    agenda,
    [
      '【前回（12/1 RED週礼）からの引き継ぎ】',
      '1. ToDo の確認',
      '   ・新しいToDo／担当：亀谷新',
      '',
      '【今回の議題】',
      '①今週の生徒数増減確認',
      '②KKTSチェック',
      '③カンヅメ合宿AAR https://docs.google.com/document/d/x/edit',
      '',
    ].join('\n'),
  );
  assert.deepEqual(agendaPreview(agenda), ['①今週の生徒数増減確認', '②KKTSチェック', '前回からの引き継ぎ 1件']);
});

test('currentAgendaOf: 見出しが無ければ全体、あれば「今回の議題」の下だけ', () => {
  assert.equal(currentAgendaOf('1. 報告\n2. 相談\n'), '1. 報告\n2. 相談');
  assert.equal(currentAgendaOf('【前回からの引き継ぎ】\n・a\n\n【今回の議題】\n\n・b\n'), '・b');
  assert.equal(currentAgendaOf('【前回からの引き継ぎ】\n・a\n\n【今回の議題】\n'), '');
});

test('repeatsAgenda: RED個別だけ前回の議題を写す', () => {
  assert.equal(repeatsAgenda('RED個別'), true);
  assert.equal(repeatsAgenda('小中等部'), false);
  assert.equal(repeatsAgenda(''), false);
});

test('agendaPreview: 次回の下書きは今回の議題を先に出し、引き継ぎは件数の1行にまとめる', () => {
  const agenda = buildNextAgenda({
    title: '定例', date: '2026/10/14', agenda: '1. 冬期講習（未実施）',
    decisions: [{ title: '担当割り振り', owner: '池田', due: '' }], pending: '', todos: '', next: '',
  }) + '・冬期講習の時間割\n・教室の割り当て\n・年末の予定';
  assert.deepEqual(agendaPreview(agenda), ['冬期講習の時間割', '教室の割り当て', '前回からの引き継ぎ 2件']);
  // 今回の議題をまだ書いていないとき
  assert.deepEqual(agendaPreview(agenda.split('【今回の議題】')[0] + '【今回の議題】\n'), ['前回からの引き継ぎ 2件']);
});

test('agendaPreview: ふつうの議題・レジュメは先頭から（記号・番号を落とす）', () => {
  assert.deepEqual(
    agendaPreview('1. 9月度 実績報告\n   (1) 生徒数・前年比\n2. 中間テスト対策\n3. 冬期講習'),
    ['9月度 実績報告', '(1) 生徒数・前年比', '中間テスト対策'],
  );
});

// ---- 削除できる人 ----
const ADMIN = '総務・人事・支援・管理';
const target = { campus: '小中等部', user: '直江', minutesId: '' };

test('その部門の人・事前共有した本人・管理部門は削除できる', () => {
  assert.equal(canDeletePreshare({ name: '太田', campus: '小中等部' }, target, ADMIN), true);
  assert.equal(canDeletePreshare({ name: '直江', campus: 'RED個別' }, target, ADMIN), true);
  assert.equal(canDeletePreshare({ name: '安藤', campus: ADMIN }, target, ADMIN), true);
});

test('ほかの部門の人は削除できない', () => {
  assert.equal(canDeletePreshare({ name: '福元', campus: 'RED個別' }, target, ADMIN), false);
  assert.equal(canDeletePreshare(null, target, ADMIN), false);
  // 共有者の名前が空の行は、名前が空の人と一致させない。
  assert.equal(canDeletePreshare({ name: '', campus: 'RED個別' }, { ...target, user: '' }, ADMIN), false);
});

test('議事録を保存済みの事前共有は、誰も削除できない', () => {
  const done = { ...target, minutesId: 'm-1' };
  assert.equal(canDeletePreshare({ name: '直江', campus: '小中等部' }, done, ADMIN), false);
  assert.equal(canDeletePreshare({ name: '安藤', campus: ADMIN }, done, ADMIN), false);
});
