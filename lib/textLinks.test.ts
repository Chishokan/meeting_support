// 文章の中のリンクの切り分け（textLinks.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitLinks } from './textLinks.ts';

test('splitLinks: URL とアプリ内の議事録リンクを切り出す', () => {
  assert.deepEqual(splitLinks('前回の議事録：/dashboard?minutes=m%201\n資料（https://docs.google.com/d/x/edit）。'), [
    { text: '前回の議事録：' },
    { text: '/dashboard?minutes=m%201', href: '/dashboard?minutes=m%201' },
    { text: '\n資料（' },
    { text: 'https://docs.google.com/d/x/edit', href: 'https://docs.google.com/d/x/edit' },
    { text: '）。' },
  ]);
});

test('splitLinks: リンクが無ければそのまま1つ', () => {
  assert.deepEqual(splitLinks('①生徒数'), [{ text: '①生徒数' }]);
  assert.deepEqual(splitLinks(''), [{ text: '' }]);
});
