// ヘルプデスク「研修」タブの研修動画・資料（lib/training.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeForSearch, splitQuery } from './manualSearch.ts';
import {
  TRAINING_COURSES,
  TRAINING_LESSONS,
  matchesKind,
  trainingSearchText,
  youtubeEmbedUrl,
  youtubeWatchUrl,
  type TrainingLesson,
} from './training.ts';

const courseLabel = (l: TrainingLesson): string => TRAINING_COURSES.find((c) => c.id === l.course)?.label ?? '';
const find = (q: string): string[] =>
  TRAINING_LESSONS.filter((l) => {
    const hay = normalizeForSearch(trainingSearchText(l, courseLabel(l)));
    return splitQuery(q).every((w) => hay.includes(w));
  }).map((l) => l.id);

test('どの研修にも分類があり、id が重ならず、番号は分類ごとに 1 からの通し番号', () => {
  const ids = new Set<string>(TRAINING_COURSES.map((c) => c.id));
  for (const l of TRAINING_LESSONS) assert.ok(ids.has(l.course), `${l.id} の分類 ${l.course} が無い`);
  assert.equal(new Set(TRAINING_LESSONS.map((l) => l.id)).size, TRAINING_LESSONS.length);
  for (const c of TRAINING_COURSES) {
    const nos = TRAINING_LESSONS.filter((l) => l.course === c.id).map((l) => l.no);
    assert.deepEqual(nos, nos.map((_, i) => i + 1), `${c.id} の番号`);
  }
});

test('Color から写した件数（CB研 30・総会 1）', () => {
  assert.equal(TRAINING_LESSONS.filter((l) => l.course === 'cb').length, 30);
  assert.equal(TRAINING_LESSONS.filter((l) => l.course === 'blue').length, 1);
});

test('動画は YouTube の ID（11文字）、資料は https のURL。Color にあった「\\」は残っていない', () => {
  for (const l of TRAINING_LESSONS) {
    for (const v of l.videos) assert.match(v.youtubeId, /^[A-Za-z0-9_-]{11}$/, l.id);
    for (const d of l.docs) {
      assert.ok(d.href.startsWith('https://'), `${l.id} ${d.href}`);
      assert.ok(!d.href.includes('\\'), `${l.id} ${d.href}`);
      assert.doesNotThrow(() => new URL(d.href), l.id);
    }
  }
});

test('動画も資料も無い研修には、そのわけ（pending）がある', () => {
  for (const l of TRAINING_LESSONS) {
    if (l.videos.length === 0 && l.docs.length === 0) assert.ok(l.pending, `${l.id} に pending が無い`);
  }
});

test('YouTube の URL を作る', () => {
  assert.equal(youtubeWatchUrl('B9pQX_P1EdE'), 'https://www.youtube.com/watch?v=B9pQX_P1EdE');
  assert.equal(youtubeEmbedUrl('B9pQX_P1EdE'), 'https://www.youtube-nocookie.com/embed/B9pQX_P1EdE?rel=0');
});

test('種類で絞り込む', () => {
  const cb03 = TRAINING_LESSONS.find((l) => l.id === 'cb-03')!;
  const cb12 = TRAINING_LESSONS.find((l) => l.id === 'cb-12')!;
  assert.ok(matchesKind(cb03, 'video') && matchesKind(cb03, 'doc') && matchesKind(cb03, 'all'));
  assert.ok(!matchesKind(cb12, 'video') && !matchesKind(cb12, 'doc') && matchesKind(cb12, 'all'));
});

test('題名・メモ・資料名・番号で探せる（全角・半角、カタカナ・ひらがなを区別しない）', () => {
  assert.deepEqual(find('コピー機'), ['cb-20', 'cb-21']);
  assert.deepEqual(find('こぴー機 動画'), ['cb-21']);
  assert.deepEqual(find('金品管理'), ['cb-25']);
  assert.deepEqual(find('来客'), ['cb-03']);
  assert.ok(find('ｎｏ.７').includes('cb-07'));
  assert.deepEqual(find('総会'), ['blue-01']);
  assert.equal(find('').length, TRAINING_LESSONS.length);
});
