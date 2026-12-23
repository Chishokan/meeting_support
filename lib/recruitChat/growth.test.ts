import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { LEVELS, UNKNOWN_PHRASE, growthNote, growthOf, isUnknownAnswer, lessonsText } from './growth.ts';
import { buildRecruitChatSystem } from './prompt.ts';

test('育ち方：答えた数で姿が決まり、次の姿まであと何問かが出る', () => {
  assert.deepEqual(growthOf(0), { level: 1, name: 'ひよこ', answered: 0, next: 50, toNext: 50 });
  assert.deepEqual(growthOf(49), { level: 1, name: 'ひよこ', answered: 49, next: 50, toNext: 1 });
  assert.equal(growthOf(50).level, 2);
  assert.equal(growthOf(199).level, 2);
  assert.equal(growthOf(200).name, 'はばたき');
  const top = growthOf(10000);
  assert.equal(top.level, 4);
  assert.equal(top.next, null);
  assert.equal(top.toNext, 0);
  // おかしな数は 0 として扱う
  assert.equal(growthOf(-3).answered, 0);
  assert.equal(growthOf(Number.NaN).level, 1);
});

test('育ち方：姿は1から順に並び、なる数は増えていく', () => {
  LEVELS.forEach((l, i) => {
    assert.equal(l.level, i + 1);
    if (i === 0) assert.equal(l.from, 0);
    else assert.ok(l.from > LEVELS[i - 1].from);
  });
});

test('窓（widget.js）の絵の数と、public の絵が、育ち方の段階とそろっている', () => {
  const widget = readFileSync(path.join(process.cwd(), 'public', 'recruit-chat', 'widget.js'), 'utf8');
  const start = widget.indexOf('avatars: [');
  const end = widget.indexOf('greeting:', start);
  assert.ok(start > 0 && end > start, '窓に姿ごとの絵がある');
  const svgs = widget.slice(start, end).match(/<svg /g) ?? [];
  assert.equal(svgs.length, LEVELS.length, '姿の数だけ絵がある');
  for (const l of LEVELS) {
    const svg = readFileSync(path.join(process.cwd(), 'public', 'recruit-chat', 'sho', `lv${l.level}.svg`), 'utf8');
    assert.ok(svg.includes('viewBox="0 0 120 120"'));
  }
  assert.ok(widget.includes("'/api/recruit-chat/stats'"), '窓はいまの姿をサーバに聞く');
  assert.ok(widget.includes("'X-Sho-Answered'"), '答えたあとに育ったかを知る');
});

test('答えられなかった質問：指示の言い方を、見分けられる', () => {
  const sys = buildRecruitChatSystem('資料A');
  assert.ok(sys.includes(UNKNOWN_PHRASE), '指示に、答えられないときの言い方がそのまま入っている');
  assert.ok(isUnknownAnswer(`${UNKNOWN_PHRASE}。採用LINEでお問い合わせください：https://line.me/R/ti/p/@271yqsvj`));
  assert.ok(isUnknownAnswer('その点はこちらの資料にないため、採用LINEでお問い合わせください'), '前の言い方も見分ける');
  assert.ok(!isUnknownAnswer('はい、授業はしません。面談や声かけが中心です。'));
  assert.ok(!isUnknownAnswer('その人ごとに決まることなので、担当の人に聞くのがいちばんです。'), 'その人ごとに決まることは、教える質問にしない');
});

test('いまの姿と、人事が教えた答えを、指示の文にする', () => {
  const note = growthNote(growthOf(120));
  assert.ok(note.includes('Lv.2「わかどり」'));
  assert.ok(note.includes('120件'));
  assert.ok(note.includes('話し方・答え方の決まりは同じ'), '育っても決まりは変わらない');

  assert.equal(lessonsText([]), '');
  assert.equal(lessonsText([{ question: '  ', answer: 'A' }, { question: 'Q', answer: ' ' }]), '', '空の質問・答えは入れない');
  const t = lessonsText([{ question: '車で\n通勤できますか？', answer: 'はい、できます。駐車場は校舎ごとにちがいます。' }]);
  assert.ok(t.startsWith('【人事が教えたこと】'));
  assert.ok(t.includes('Q：車で 通勤できますか？\nA：はい、できます。'));
  assert.ok(t.includes('答え方の決まりは、ここでも同じ'));
});
