// ヘルプデスク「研修」タブの研修動画・資料（lib/training.ts）のテスト。  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeForSearch, splitQuery } from './manualSearch.ts';
import {
  TRAINING_COURSES,
  TRAINING_LESSONS,
  VIDEO_DONE_RATIO,
  canViewTrainingStatus,
  courseProgress,
  durationToSeconds,
  findLesson,
  isLessonItem,
  isReflectionDate,
  lessonDone,
  lessonItems,
  matchesKind,
  mergeSeconds,
  progressKey,
  summarizeUsers,
  trainingSearchText,
  validateReflection,
  videoDone,
  videoDuration,
  youtubeEmbedUrl,
  youtubeWatchUrl,
  type TrainingLesson,
  type TrainingProgressMap,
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

// ------------------------------------------------------------
// 受講チェック（v1.57.0）
// ------------------------------------------------------------

const lesson = (id: string): TrainingLesson => findLesson(id)!;
const doneAll = (ids: string[]): TrainingProgressMap =>
  Object.fromEntries(ids.flatMap((id) => lessonItems(lesson(id)).map((i) => [progressKey(id, i), { done: true }])));

test('研修の項目：動画1本ずつ・資料1つずつ。どちらも無い研修は「確認しました」', () => {
  assert.deepEqual(lessonItems(lesson('cb-03')), ['v:oBtXIQRXoqA', 'v:RBkP5qu0_Ls', 'd:0']);
  assert.deepEqual(lessonItems(lesson('cb-01')), ['d:0']);
  assert.deepEqual(lessonItems(lesson('cb-04')), ['v:zLmoUV5YzG8']);
  for (const id of ['cb-12', 'cb-18', 'cb-19']) assert.deepEqual(lessonItems(lesson(id)), ['confirm'], id);
  assert.ok(isLessonItem(lesson('cb-03'), 'd:0'));
  assert.ok(!isLessonItem(lesson('cb-03'), 'd:1'));
  assert.ok(!isLessonItem(lesson('cb-03'), 'confirm'));
  assert.ok(isLessonItem(lesson('cb-12'), 'confirm'));
});

test('研修のすべての項目が済むとチェック。CB研の進み具合と残り', () => {
  const p: TrainingProgressMap = { [progressKey('cb-03', 'v:oBtXIQRXoqA')]: { done: true }, [progressKey('cb-03', 'd:0')]: { done: true } };
  assert.equal(lessonDone(lesson('cb-03'), p), false); // 2本目の動画がまだ
  p[progressKey('cb-03', 'v:RBkP5qu0_Ls')] = { done: false, watched: 10, duration: 37 };
  assert.equal(lessonDone(lesson('cb-03'), p), false);
  p[progressKey('cb-03', 'v:RBkP5qu0_Ls')] = { done: true };
  assert.equal(lessonDone(lesson('cb-03'), p), true);

  const cbIds = TRAINING_LESSONS.filter((l) => l.course === 'cb').map((l) => l.id);
  const almost = doneAll(cbIds.filter((id) => id !== 'cb-19'));
  const cp = courseProgress('cb', almost);
  assert.deepEqual([cp.done, cp.total, cp.left.map((l) => l.id)], [29, 30, ['cb-19']]);
  assert.equal(courseProgress('cb', doneAll(cbIds)).left.length, 0);
  assert.equal(courseProgress('blue', doneAll(cbIds)).done, 0);
});

test('動画：長さの8割以上を再生すると済み。長さは lib の値を優先する', () => {
  assert.equal(VIDEO_DONE_RATIO, 0.8);
  assert.equal(durationToSeconds('1:22'), 82);
  assert.equal(durationToSeconds('39:14'), 2354);
  assert.equal(durationToSeconds('1:02:03'), 3723);
  assert.equal(durationToSeconds('39:14:00'), 141240); // 時:分:秒として読む（lib には入れていない）
  assert.equal(durationToSeconds(''), null);
  assert.equal(durationToSeconds('abc'), null);

  const v = lesson('cb-02').videos[0]; // 1:22
  assert.equal(videoDuration(v, 5), 82); // 画面が短い長さを送っても lib の長さ
  const blue = lesson('blue-01').videos[0]; // 長さの記録なし
  assert.equal(videoDuration(blue, 2354.6), 2354);
  assert.equal(videoDuration(blue, 0), 0);
  assert.equal(videoDuration(blue, 99999999), 0);

  assert.equal(videoDone(65, 82), false);
  assert.equal(videoDone(66, 82), true); // ceil(82 × 0.8) = 66
  assert.equal(videoDone(10, 0), false);
});

test('再生した秒を合わせる：重なり・範囲外・整数でない値は除く', () => {
  assert.deepEqual(mergeSeconds([0, 1, 2], [2, 3, 3, 4], 10), [0, 1, 2, 3, 4]);
  assert.deepEqual(mergeSeconds([], [-1, 5, 11, 2.5, '7', null, 10], 10), [5, 10]);
  assert.deepEqual(mergeSeconds([9, 1], [], 0), [1, 9]); // 長さが分からないときは上限まで受け付ける
});

test('リフレクション：研修日と3つの項目は必須。前後の空白は落とす', () => {
  const ok = validateReflection({ trainingDate: '2026-12-12', summary: ' 概要 ', learnings: '学び', actions: '行動\r\n2行目' });
  assert.deepEqual(ok, { ok: true, value: { trainingDate: '2026-12-12', summary: '概要', learnings: '学び', actions: '行動\n2行目' } });
  const noDate = validateReflection({ trainingDate: '2026-13-01', summary: 'a', learnings: 'b', actions: 'c' });
  assert.equal(noDate.ok, false);
  const empty = validateReflection({ trainingDate: '2026-12-12', summary: 'a', learnings: '  ', actions: 'c' });
  assert.ok(!empty.ok && empty.error.includes('気づき'));
  const long = validateReflection({ trainingDate: '2026-12-12', summary: 'a'.repeat(2001), learnings: 'b', actions: 'c' });
  assert.equal(long.ok, false);

  const now = new Date('2026-12-14T03:00:00Z');
  assert.ok(isReflectionDate('2026-12-14', now));
  assert.ok(!isReflectionDate('2026-12-20', now)); // 先の日付
  assert.ok(!isReflectionDate('2019-12-31', now));
  assert.ok(!isReflectionDate('2026-02-30', now));
});

test('リフレクションを出せるのは CB研', () => {
  assert.deepEqual(TRAINING_COURSES.filter((c) => c.reflection).map((c) => c.id), ['cb']);
});

test('受講状況を見られるのは管理部門と管理者。スタッフは見られない', () => {
  const ADMIN = '総務・人事・支援・管理';
  assert.ok(canViewTrainingStatus({ campus: ADMIN }, ADMIN));
  assert.ok(canViewTrainingStatus({ campus: 'RED個別', role: 'admin' }, ADMIN));
  assert.ok(!canViewTrainingStatus({ campus: 'RED個別', role: 'staff' }, ADMIN));
  assert.ok(!canViewTrainingStatus({ campus: ADMIN, role: 'teacher' }, ADMIN));
  assert.ok(!canViewTrainingStatus(null, ADMIN));
});

test('受講状況の一覧：人ごとに済みの数・最後の記録・リフレクションをまとめ、最近の人が上', () => {
  const rows = [
    { email: 'a@x.jp', userName: '甲', campus: 'RED個別', lessonId: 'cb-01', item: 'd:0', done: true, updatedAt: '2026-12-14T01:00:00Z' },
    { email: 'a@x.jp', userName: '甲', campus: 'RED個別', lessonId: 'cb-02', item: 'v:8UuFFu2jiOE', done: false, updatedAt: '2026-12-14T02:00:00Z' },
    { email: 'b@x.jp', userName: '乙', campus: 'NEP', lessonId: 'cb-04', item: 'v:zLmoUV5YzG8', done: true, updatedAt: '2026-12-14T03:00:00Z' },
  ];
  const refl = [{
    email: 'a@x.jp', userName: '甲', campus: 'RED個別', courseId: 'cb' as const, trainingName: 'CB', trainingDate: '2026-12-14',
    summary: 's', learnings: 'l', actions: 'a', submittedAt: '2026-12-14T00:30:00Z', updatedAt: '2026-12-14T00:30:00Z',
  }];
  const u = summarizeUsers(rows, refl);
  assert.deepEqual(u.map((x) => x.email), ['b@x.jp', 'a@x.jp']);
  assert.deepEqual(u[1].courses.cb, { done: 1, total: 30 }); // 動画の途中は数えない
  assert.equal(u[1].lastAt, '2026-12-14T02:00:00Z');
  assert.equal(u[1].reflections.length, 1);
  assert.equal(u[0].name, '乙');
  assert.deepEqual(u[0].courses.cb, { done: 1, total: 30 });
});
