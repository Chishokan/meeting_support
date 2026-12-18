// 通知表の決まりと計算（model.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SUBJECT_KEYS, cleanRatings, diffRatings, emptyRatings, filledCount, findRecord, fromAiInput, listRows, looseRatings, matchStudents, parseRating,
  prevRecord, prevTerm, recordId, rowsToCsv, schoolYearOf, submitRate, suspicious, termOf, total5, total9,
  type Ratings, type TsuRecord, type TsuStudent,
} from './model.ts';

const R = (v: Partial<Ratings>): Ratings => ({ ...emptyRatings(), ...v });
const all = (n: number): Ratings => Object.fromEntries(SUBJECT_KEYS.map((k) => [k, n])) as Ratings;
const norm = (v: unknown) => String(v ?? '').normalize('NFKC').replace(/\s/g, '');

test('9教科で、技術・家庭は1つ（技家）', () => {
  assert.equal(SUBJECT_KEYS.length, 9);
  assert.ok(SUBJECT_KEYS.includes('tk'));
});

test('年度と学期：日本時間で 4月始まり。12月〜1月は2学期の通知表を集める', () => {
  assert.equal(schoolYearOf(new Date('2026-12-25T10:00:00+09:00')), 2026);
  assert.equal(termOf(new Date('2026-12-25T10:00:00+09:00')), '2学期');
  assert.equal(schoolYearOf(new Date('2027-01-08T10:00:00+09:00')), 2026);
  assert.equal(termOf(new Date('2027-01-08T10:00:00+09:00')), '2学期');
  assert.equal(termOf(new Date('2027-03-24T10:00:00+09:00')), '3学期');
  assert.equal(schoolYearOf(new Date('2027-03-31T23:30:00+09:00')), 2026);
  // 日本時間では4月1日（UTC では3月31日）
  assert.equal(schoolYearOf(new Date('2027-03-31T15:30:00Z')), 2027);
  assert.equal(termOf(new Date('2026-07-20T10:00:00+09:00')), '1学期');
});

test('前の学期：1学期の前は、前の年度の3学期', () => {
  assert.deepEqual(prevTerm(2026, '2学期'), { year: 2026, term: '1学期' });
  assert.deepEqual(prevTerm(2026, '1学期'), { year: 2025, term: '3学期' });
});

test('行のID：同じ年度・学期・生徒は同じID（保存し直すと上書きになる）', () => {
  assert.equal(recordId(2026, '2学期', 'S001'), '2026-2-S001');
  assert.equal(recordId(2026, '2学期', 'S001'), recordId(2026, '2学期', 'S001'));
  assert.notEqual(recordId(2026, '2学期', 'S001'), recordId(2026, '1学期', 'S001'));
});

test('評定の検査：1〜5 と空だけ通す。全角の数字も読む', () => {
  assert.equal(parseRating('4'), 4);
  assert.equal(parseRating('５'), 5);
  assert.equal(parseRating(''), null);
  assert.equal(parseRating(null), null);
  assert.equal(parseRating('*'), 'bad');
  assert.equal(parseRating('0'), 'bad');
  assert.equal(parseRating('6'), 'bad');
  assert.equal(parseRating('A'), 'bad');
  assert.equal(parseRating(4.5), 'bad');
  const ok = cleanRatings({ ja: '3', en: 4, ma: '', tk: '５' });
  assert.ok(ok.ok);
  if (ok.ok) assert.deepEqual(ok.value, R({ ja: 3, en: 4, tk: 5 }));
  const ng = cleanRatings({ ja: '3', so: '*' });
  assert.deepEqual(ng, { ok: false, reason: 'bad_rating', subject: '社会' });
  assert.deepEqual(looseRatings({ ja: 3, so: '*', xx: 5 }), R({ ja: 3 }));
});

test('合計：教科がそろったときだけ出す（欠けたまま足さない）', () => {
  assert.equal(total9(all(4)), 36);
  assert.equal(total9(R({ ...all(4), tk: null })), null);
  assert.equal(total5(R({ ja: 3, en: 4, ma: 5, so: 3, sc: 4 })), 19);
  assert.equal(total5(R({ ja: 3, en: 4 })), null);
  assert.equal(filledCount(R({ ja: 3, en: 4 })), 2);
});

test('AI の返事：技術・家庭が1つなら技家へ。分かれていて違う値なら空にして知らせる', () => {
  const one = fromAiInput({ kokugo: 4, eigo: 5, sugaku: 3, shakai: 3, rika: 4, ongaku: 5, bijutsu: 4, hotai: 3, gika: 4 });
  assert.deepEqual(one.ratings, { ja: 4, en: 5, ma: 3, so: 3, sc: 4, mu: 5, ar: 4, pe: 3, tk: 4 });
  assert.equal(one.note, '');
  const same = fromAiInput({ kokugo: 4, gika: null, gijutsu: 3, katei: 3 });
  assert.equal(same.ratings.tk, 3);
  const half = fromAiInput({ gika: null, gijutsu: 4, katei: null });
  assert.equal(half.ratings.tk, 4);
  const split = fromAiInput({ gika: null, gijutsu: 3, katei: 4 });
  assert.equal(split.ratings.tk, null);
  assert.match(split.note, /技術 3・家庭 4/);
  // 1〜5 以外・変な値は捨てる
  assert.deepEqual(fromAiInput({ kokugo: 9, eigo: 'A', sugaku: '3' }).ratings, R({ ma: 3 }));
  assert.deepEqual(fromAiInput(null).ratings, emptyRatings());
});

test('前の学期との差：両方に評定のある教科だけを見る。2以上動いた教科は読み違いを疑う', () => {
  const prev = R({ ja: 3, en: 4, ma: 5, so: 3 });
  const cur = R({ ja: 4, en: 4, ma: 3, sc: 5 });
  const d = diffRatings(cur, prev);
  assert.deepEqual(d.up, ['ja']);
  assert.deepEqual(d.down, ['ma']);
  assert.deepEqual(d.delta, { ja: 1, en: 0, ma: -2 });
  assert.deepEqual(suspicious(cur, prev), ['ma']);
  assert.deepEqual(diffRatings(cur, null), { up: [], down: [], delta: {} });
});

const students: TsuStudent[] = [
  { studentId: 'S1', dept: '小中等部', campus: '駅前校', school: '山澄', grade: '中3', name: '前田 結菜' },
  { studentId: 'S2', dept: '小中等部', campus: '大野校', school: '大野', grade: '中1', name: '前田 結菜' },
  { studentId: 'S3', dept: '小中等部', campus: '駅前校', school: '祇園', grade: '中2', name: '松本 真宙' },
  { studentId: 'S4', dept: '小中等部', campus: '駅前校', school: '祇園', grade: '中1', name: '松本 朔弥' },
];

test('名簿との照合：空白のあり・なしを同じに見る。同姓同名は校舎・学年で決める', () => {
  const a = matchStudents('前田結菜', '駅前校', '中3', students, norm);
  assert.equal(a.list[0].studentId, 'S1');
  assert.equal(a.sure, true);
  // 校舎も学年も合わない同姓同名が2人 → 決めない
  const b = matchStudents('前田 結菜', '日野校', '中2', students, norm);
  assert.equal(b.list.length, 2);
  assert.equal(b.sure, false);
  // 姓だけ：同じ校舎の候補を出すが、決めない
  const c = matchStudents('松本', '駅前校', '中1', students, norm);
  assert.deepEqual(c.list.map((s) => s.studentId), ['S3', 'S4']);
  assert.equal(c.sure, false);
  assert.deepEqual(matchStudents('', '駅前校', '中1', students, norm), { list: [], sure: false });
  assert.deepEqual(matchStudents('山田 太郎', '駅前校', '中1', students, norm).list, []);
});

function rec(year: number, term: '1学期' | '2学期' | '3学期', studentId: string, ratings: Ratings): TsuRecord {
  return {
    id: recordId(year, term, studentId), year, term, studentId, dept: '小中等部', campus: '駅前校', grade: '中3', ratings, fileId: '', source: '読み取り',
    createdAt: '', createdBy: '', updatedAt: '', updatedBy: '',
  };
}

test('一覧：名簿の全員を並べ、未提出は空。前の学期との差と提出率', () => {
  const records = [rec(2026, '1学期', 'S1', all(3)), rec(2026, '2学期', 'S1', R({ ...all(3), ma: 4 })), rec(2026, '2学期', 'S3', all(4))];
  const rows = listRows(students, records, 2026, '2学期');
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0].diff.up, ['ma']);
  assert.equal(rows[1].record, null);
  assert.equal(rows[2].prev, null);
  assert.deepEqual(submitRate(rows), { done: 2, all: 4, rate: 0.5 });
  assert.equal(findRecord(records, 2026, '2学期', 'S1')?.ratings.ma, 4);
  assert.equal(prevRecord(records, 2026, '2学期', 'S1')?.ratings.ma, 3);
  assert.equal(prevRecord(records, 2026, '1学期', 'S1'), undefined);
  const csv = rowsToCsv(rows, 2026, '2学期');
  const lines = csv.replace('﻿', '').trim().split('\r\n');
  assert.equal(lines.length, 5);
  assert.match(lines[0], /^年度,学期,校舎,学年,中学校,氏名,国語,英語,数学,社会,理科,音楽,美術,保体,技家,9教科計,5教科計/);
  assert.match(lines[1], /^2026,2学期,駅前校,中3,山澄,前田 結菜,3,3,4,3,3,3,3,3,3,28,16,数学,,読み取り$/);
  assert.match(lines[2], /未提出$/);
});
