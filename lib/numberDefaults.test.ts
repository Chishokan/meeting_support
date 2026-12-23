// 数値報告の生徒数の初期値（numberDefaults.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthEnd, nextStudents, putStudents, sameStudents, studentValues } from './numberDefaults.ts';

const A = studentValues({ grades: { 中3: '19', 中2: '6', 小2: '0' }, total: 25, budget: '35' });
const B = studentValues({ grades: { 中3: '11' }, total: 11, budget: '20' });
// 予算の入っていない表
const C = studentValues({ grades: { 中3: '11' }, total: 11, budget: '' });

test('monthEnd: 対象月の末日', () => {
  assert.equal(monthEnd('2026年12月分'), '2026-12-31');
  assert.equal(monthEnd('2028年2月分'), '2028-02-29');
  assert.equal(monthEnd('2026年冬期'), '');
  assert.equal(monthEnd('2026年13月分'), '');
});

test('studentValues: 合計・学年別・目標（予算）。0名の学年と、予算が無いときの目標は空欄', () => {
  assert.deepEqual(A, { 'students.end': '25', 'studentsByGrade.中3': '19', 'studentsByGrade.中2': '6', 'students.target': '35' });
  assert.deepEqual(C, { 'students.end': '11', 'studentsByGrade.中3': '11' });
});

test('nextStudents: 空欄なら入れ、ほかの項目は変えない', () => {
  const v = { 'enroll.target': '3', 'studentsLastByGrade.中3': '8' };
  assert.deepEqual(nextStudents(v, A, {}, false), { ...v, ...A });
});

test('nextStudents: 自動で入れたままなら、対象月に合わせて入れ替える（表が無ければ空に戻す）', () => {
  assert.deepEqual(nextStudents(A, B, A, false), B);
  assert.deepEqual(nextStudents(A, {}, A, false), {});
});

test('nextStudents: 人が直した人数は残す。教室を切り替えたら前の教室の人数は残さない', () => {
  const mine = { ...A, 'students.end': '26', 'studentsByGrade.中3': '20' };
  assert.deepEqual(nextStudents(mine, B, A, false), { ...mine, 'students.target': '20' });
  assert.deepEqual(nextStudents(mine, B, A, true), B);
  assert.deepEqual(nextStudents(mine, {}, A, true), {});
});

test('nextStudents: 目標だけ直したら目標は残し、月末は入れ替える', () => {
  const mine = { ...A, 'students.target': '40' };
  assert.deepEqual(nextStudents(mine, B, A, false), { ...B, 'students.target': '40' });
  assert.deepEqual(nextStudents(mine, B, A, true), B);
  assert.deepEqual(nextStudents({ 'students.target': '40' }, C, {}, false), { ...C, 'students.target': '40' });
  const both = { ...A, 'students.end': '26', 'students.target': '40' };
  assert.equal(nextStudents(both, B, A, false), both);
});

test('sameStudents / putStudents: 予算の無い表なら、目標は比べず、消さない', () => {
  const v = { ...C, 'students.target': '40' };
  assert.equal(sameStudents(v, C), true);
  assert.deepEqual(putStudents(v, C), v);
  assert.equal(sameStudents(v, B), false);
  assert.deepEqual(putStudents(v, B), B);
});

test('sameStudents / putStudents: 空欄と未入力は同じ。昨年同月には触らない', () => {
  assert.equal(sameStudents({ ...A, 'studentsByGrade.小2': '' }, A), true);
  assert.equal(sameStudents({ ...A, 'studentsByGrade.小2': '1' }, A), false);
  assert.deepEqual(putStudents({ ...A, 'students.last': '20' }, B), { 'students.last': '20', ...B });
});
