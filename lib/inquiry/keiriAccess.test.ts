// 経理画面を開ける部門（lib/inquiry/keiriAccess.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canUseKeiri, KEIRI_DEPT } from './keiriAccess.ts';
import { ADMIN_CAMPUS, STAFF } from '../core/staff.ts';

test('経理画面の部門名は、職員マスタの管理部門と同じ', () => {
  assert.equal(KEIRI_DEPT, ADMIN_CAMPUS);
});

test('管理部門だけが経理画面を開ける', () => {
  assert.equal(canUseKeiri(ADMIN_CAMPUS), true);
});

test('小中等部をふくむ、ほかの部門は開けない', () => {
  for (const g of STAFF) {
    if (g.campus === ADMIN_CAMPUS) continue;
    assert.equal(canUseKeiri(g.campus), false, g.campus);
  }
  // 問合せ管理（台帳）を開ける部門のうち、経理画面を開けるのは管理部門だけ
  assert.deepEqual(['小中等部', ADMIN_CAMPUS].filter((d) => canUseKeiri(d)), [ADMIN_CAMPUS]);
});

test('部門が無い・空・前後に空白があるものは開けない', () => {
  assert.equal(canUseKeiri(''), false);
  assert.equal(canUseKeiri(undefined), false);
  assert.equal(canUseKeiri(null), false);
  assert.equal(canUseKeiri(` ${ADMIN_CAMPUS}`), false);
});
