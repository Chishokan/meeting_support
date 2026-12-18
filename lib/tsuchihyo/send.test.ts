// 送信ページの開け閉め（send.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowSend, sendState } from './send.ts';

test('合言葉：未設定・短すぎるなら閉じたまま。違えば bad_token', () => {
  delete process.env.TSUCHIHYO_SEND_TOKEN;
  delete process.env.TSUCHIHYO_SEND_UNTIL;
  assert.equal(sendState('anything'), 'closed');
  process.env.TSUCHIHYO_SEND_TOKEN = 'short';
  assert.equal(sendState('short'), 'closed');
  process.env.TSUCHIHYO_SEND_TOKEN = 'abcdefgh12345678';
  assert.equal(sendState('abcdefgh12345678'), 'open');
  assert.equal(sendState('abcdefgh1234567X'), 'bad_token');
  assert.equal(sendState(''), 'bad_token');
});

test('受付の最終日：日本時間のその日の終わりまで開く', () => {
  process.env.TSUCHIHYO_SEND_TOKEN = 'abcdefgh12345678';
  process.env.TSUCHIHYO_SEND_UNTIL = '2027-01-10';
  assert.equal(sendState('abcdefgh12345678', new Date('2027-01-10T23:00:00+09:00')), 'open');
  assert.equal(sendState('abcdefgh12345678', new Date('2027-01-11T00:00:01+09:00')), 'closed');
  delete process.env.TSUCHIHYO_SEND_UNTIL;
});

test('続けて送るのを抑える：同じ IP から10分に8件まで', () => {
  const t = Date.now();
  for (let i = 0; i < 8; i++) assert.equal(allowSend('203.0.113.9', t + i), true);
  assert.equal(allowSend('203.0.113.9', t + 9), false);
  assert.equal(allowSend('203.0.113.10', t + 9), true);
  assert.equal(allowSend('203.0.113.9', t + 11 * 60 * 1000), true);
});
