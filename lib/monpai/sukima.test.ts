// スキマバイト（門配）の募集の計算（sukima.ts）と、担当の判定（model.ts の isMine）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addToStaff, applyMessage, monthsBetween, openSlots, removeFromStaff, slotWindow, timeLabel, validateApply } from './sukima.ts';
import { isMine, type MonpaiRecord } from './model.ts';

let seq = 0;
function rec(p: Partial<MonpaiRecord>): MonpaiRecord {
  return {
    id: `r${++seq}`, date: '2026-12-03', time: '16:00-16:45', district: '大野', school: '大野中', staff1: '', staff2: '',
    material: '', planned: 100, done: null, status: '予定', reason: '', memo: '',
    createdAt: '', createdBy: '', updatedAt: '', updatedBy: '', ...p,
  };
}

test('openSlots: 予定の門配だけを、期間内・締め切り以外で、日付と時間の順に出す', () => {
  const w = slotWindow('2026-11-30', 1, 35); // 12/1〜1/4
  assert.deepEqual(w, { from: '2026-12-01', to: '2027-01-04' });
  const a = rec({ id: 'a', date: '2026-12-03', time: '17:30' });
  const b = rec({ id: 'b', date: '2026-12-03', time: '15:15-15:45', school: '大野小' });
  const c = rec({ id: 'c', date: '2026-12-02', time: '' });
  const slots = openSlots([
    a, b, c,
    rec({ id: 'today', date: '2026-11-30' }), // 今日は出さない（明日から）
    rec({ id: 'far', date: '2027-01-05' }), // 期間外
    rec({ id: 'stop', status: '中止', reason: '雨' }),
    rec({ id: 'done', done: 80, status: '実施' }),
    rec({ id: 'closed' }),
    rec({ id: 'dup', date: '2026-12-03', time: '17:30' }), // a と同じ日・学校・時間（担当を分けて入れた行）
  ], new Set(['closed']), w);
  assert.deepEqual(slots.map((s) => s.id), ['c', 'b', 'a']);
  assert.equal(slots[1].week, '木');
  // 担当・部数・配布物は出さない
  assert.deepEqual(Object.keys(slots[0]).sort(), ['date', 'district', 'id', 'school', 'time', 'week']);
});

test('monthsBetween: 年をまたぐ', () => {
  assert.deepEqual(monthsBetween('2026-11-30', '2027-01-04'), ['2026-11', '2026-12', '2027-01']);
});

test('timeLabel: 書き方のゆれを「16:00〜16:45」にそろえる', () => {
  assert.equal(timeLabel('16:00-16:45'), '16:00〜16:45');
  assert.equal(timeLabel('15:15-'), '15:15〜');
  assert.equal(timeLabel('７時半'), '７時半');
  assert.equal(timeLabel(''), '時間は連絡します');
});

test('addToStaff: 空いている担当欄に入れ、埋まっていれば担当2に「、」でつなぐ', () => {
  assert.deepEqual(addToStaff({ staff1: '', staff2: '' }, '山田 太郎'), { staff1: '山田太郎', staff2: '' });
  assert.deepEqual(addToStaff({ staff1: '松田', staff2: '' }, '山田太郎'), { staff1: '松田', staff2: '山田太郎' });
  assert.deepEqual(addToStaff({ staff1: '松田', staff2: '中山' }, '山田太郎'), { staff1: '松田', staff2: '中山、山田太郎' });
  assert.equal(addToStaff({ staff1: '松田', staff2: '中山、山田太郎' }, '山田太郎'), null);
  assert.equal(addToStaff({ staff1: '山田 太郎', staff2: '' }, '山田太郎'), null);
});

test('removeFromStaff: 2人書きの中からも外し、担当1が空けば繰り上げる', () => {
  assert.deepEqual(removeFromStaff({ staff1: '松田', staff2: '中山、山田太郎' }, '山田太郎'), { staff1: '松田', staff2: '中山' });
  assert.deepEqual(removeFromStaff({ staff1: '山田太郎', staff2: '中山、松田' }, '山田太郎'), { staff1: '中山', staff2: '松田' });
  assert.deepEqual(removeFromStaff({ staff1: '山田太郎', staff2: '' }, '山田太郎'), { staff1: '', staff2: '' });
  assert.equal(removeFromStaff({ staff1: '松田', staff2: '' }, '山田太郎'), null);
});

test('isMine: 担当2の「中山、山田太郎」も本人の担当として読む（名前の中の空白では分けない）', () => {
  assert.equal(isMine({ staff1: '松田', staff2: '中山、山田太郎' }, '山田太郎'), true);
  assert.equal(isMine({ staff1: '松田', staff2: '中山、山田太郎' }, '中山花子'), true); // 姓だけの書き方
  assert.equal(isMine({ staff1: '松田 花子', staff2: '' }, '松田太郎'), false);
  assert.equal(isMine({ staff1: '松田 花子', staff2: '' }, '松田花子'), true);
});

test('validateApply: 名前・所属・回は必ず。電話は任意で、全角の数字も読む', () => {
  const ok = validateApply({ recordIds: ['a1b2c3d4-0000', 'a1b2c3d4-0000'], name: ' 山田　太郎 ', affiliation: '長崎県立大学2年', phone: '０９０－１２３４－５６７８' });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(ok.value.recordIds, ['a1b2c3d4-0000']);
    assert.equal(ok.value.name, '山田 太郎');
    assert.equal(ok.value.phone, '090-1234-5678');
  }
  const ng = validateApply({ recordIds: [], name: '山', affiliation: '', phone: 'abc' });
  assert.equal(ng.ok, false);
  if (!ng.ok) assert.equal(ng.errors.length, 4);
});

test('applyMessage: 採用LINEのチャットで誰が・どの回か分かる', () => {
  const t = applyMessage('山田 太郎', '長崎県立大学2年', [{ date: '2026-12-03', time: '16:00-16:45', district: '大野', school: '大野中' }]);
  assert.equal(t, '【門配スキマ応募】\n山田太郎（長崎県立大学2年）です。次の回に応募しました。\n・12/3（木） 16:00〜16:45　大野地区・大野中');
});
