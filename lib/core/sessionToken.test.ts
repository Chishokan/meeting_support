// 名前ログインの廃止（v1.59.0）：どのセッションを受け付けるか。
//   node --experimental-strip-types --test lib/core/sessionToken.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { decodeSessionToken, encodeSessionToken, type Session } from './sessionToken.ts';

const KEY = 'k'.repeat(40);

// auth.ts の encodeSession / decodeSession と同じ呼び方（鍵を変えて試す）
let currentKey = '';
function withKey<T>(key: string, fn: () => T): T {
  const before = currentKey;
  currentKey = key;
  try { return fn(); } finally { currentKey = before; }
}
const encodeSession = (s: Session) => encodeSessionToken(s, currentKey, 60 * 60 * 12);
const decodeSession = (raw: string) => decodeSessionToken(raw, currentKey);

const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** 名前ログインが作っていた形（署名付きだが uid が無い）を、正しい鍵で作る */
function signedWithoutUid(key: string): string {
  const payload = b64url(Buffer.from(JSON.stringify({ name: '冨松太一', campus: '総務・人事・支援・管理', exp: Math.floor(Date.now() / 1000) + 3600 }), 'utf8'));
  return `v2.${payload}.${b64url(createHmac('sha256', key).update(payload).digest())}`;
}

test('共通ログインのセッション（署名付き・uid あり）は受け付ける', () => {
  withKey(KEY, () => {
    const raw = encodeSession({ name: '冨松太一', campus: '総務・人事・支援・管理', uid: 12, email: 'a@example.com', role: 'admin' });
    assert.ok(raw.startsWith('v2.'));
    const s = decodeSession(raw);
    assert.equal(s?.name, '冨松太一');
    assert.equal(s?.uid, 12);
    assert.equal(s?.role, 'admin');
  });
});

test('名前ログインで作られたセッション（署名付きでも uid が無い）は受け付けない', () => {
  withKey(KEY, () => {
    assert.equal(decodeSession(signedWithoutUid(KEY)), null);
    assert.equal(decodeSession(encodeSession({ name: '冨松太一', campus: '総務・人事・支援・管理' })), null);
  });
});

test('鍵のある環境では、署名なしの Cookie は受け付けない', () => {
  withKey(KEY, () => {
    const unsigned = Buffer.from(JSON.stringify({ name: '冨松太一', campus: '総務・人事・支援・管理' }), 'utf8').toString('base64');
    assert.equal(decodeSession(unsigned), null);
  });
});

test('署名が合わない・期限切れは受け付けない', () => {
  withKey(KEY, () => {
    const raw = encodeSession({ name: 'A', campus: 'B', uid: 1 });
    const [v, p] = raw.split('.');
    assert.equal(decodeSession(`${v}.${p}.xxxx`), null);
    const old = b64url(Buffer.from(JSON.stringify({ name: 'A', campus: 'B', uid: 1, exp: 1 }), 'utf8'));
    assert.equal(decodeSession(`v2.${old}.${b64url(createHmac('sha256', KEY).update(old).digest())}`), null);
  });
});

test('鍵の無い手元の環境だけは、署名なしの Cookie（名前と部門）を受け付ける', () => {
  withKey('', () => {
    const unsigned = Buffer.from(JSON.stringify({ name: '架空', campus: '小中等部', role: 'admin' }), 'utf8').toString('base64');
    // 署名なしは書き換えられるので、名前と部門だけを使う
    assert.deepEqual(decodeSession(unsigned), { name: '架空', campus: '小中等部' });
  });
});

test('uid は数（給与アプリの users.id）。念のため数字の文字も受け付け、0 や空は受け付けない', () => {
  withKey(KEY, () => {
    assert.equal(decodeSession(encodeSession({ name: 'A', campus: 'B', uid: '15' as unknown as number }))?.name, 'A');
    assert.equal(decodeSession(encodeSession({ name: 'A', campus: 'B', uid: 0 })), null);
    assert.equal(decodeSession(encodeSession({ name: 'A', campus: 'B', uid: '' as unknown as number })), null);
  });
});
