// 数値報告の生徒数の初期値（numberDefaults.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthEnd, nextStudents, putStudents, sameStudents, studentValues } from './numberDefaults.ts';

const A = studentValues({ grades: { 中3: '19', 中2: '6', 小2: '0' }, total: 25 });
const B = studentValues({ grades: { 中3: '11' }, total: 11 });

test('monthEnd: 対象月の末日', () => {
  assert.equal(monthEnd('2026年12月分'), '2026-12-31');
  assert.equal(monthEnd('2028年2月分'), '2028-02-29');
  assert.equal(monthEnd('2026年冬期'), '');
  assert.equal(monthEnd('2026年13月分'), '');
});

test('studentValues: 合計と学年別。0名の学年は空欄', () => {
  assert.deepEqual(A, { 'students.end': '25', 'studentsByGrade.中3': '19', 'studentsByGrade.中2': '6' });
});

test('nextStudents: 空欄なら入れ、ほかの項目は変えない', () => {
  const v = { 'students.target': '30', 'studentsLastByGrade.中3': '8' };
  assert.deepEqual(nextStudents(v, A, {}, false), { ...v, ...A });
});

test('nextStudents: 自動で入れたままなら、対象月に合わせて入れ替える（表が無ければ空に戻す）', () => {
  assert.deepEqual(nextStudents(A, B, A, false), B);
  assert.deepEqual(nextStudents(A, {}, A, false), {});
});

test('nextStudents: 人が直した人数は残す。教室を切り替えたら前の教室の人数は残さない', () => {
  const mine = { ...A, 'students.end': '26', 'studentsByGrade.中3': '20' };
  assert.equal(nextStudents(mine, B, A, false), mine);
  assert.deepEqual(nextStudents(mine, B, A, true), B);
  assert.deepEqual(nextStudents(mine, {}, A, true), {});
});

test('sameStudents / putStudents: 空欄と未入力は同じ。昨年同月には触らない', () => {
  assert.equal(sameStudents({ ...A, 'studentsByGrade.小2': '' }, A), true);
  assert.equal(sameStudents({ ...A, 'studentsByGrade.小2': '1' }, A), false);
  assert.deepEqual(putStudents({ ...A, 'students.last': '20' }, B), { 'students.last': '20', ...B });
});
