// 要項のタブを足す（yokoTab.ts）のテスト。  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkYokoTab, templateBody, templateRules, templateSections, templateToolResult } from './yokoTab.ts';

const PAID = readFileSync('knowledge/40_要項/_TEMPLATE_有料講座.md', 'utf8');
const FREE = readFileSync('knowledge/40_要項/_TEMPLATE_無料講座.md', 'utf8');

/** テンプレートを、案内と例を消して埋めたことにする。 */
function filled(raw: string) {
  return templateBody(raw)
    .replace(/\s*←\s*あてはまるもの[^\n]*/g, '')
    .replace(/（例[：:][^）]*）/g, '未定')
    .replace(/^.*記入例.*$/gm, '');
}

test('テンプレートの本文・原則・節を取り出す', () => {
  const body = templateBody(PAID);
  assert.ok(body.startsWith('# '));
  assert.ok(!body.includes('<!--'));
  assert.ok(templateSections(body).includes('＜基本情報＞'));
  assert.ok(templateSections(body).includes('＜受講料＞'));
  assert.match(templateRules(PAID), /塾生/);
  assert.match(templateToolResult('無料講座', FREE), /この内容で要項のタブを作る/);
});

test('節がそろい、案内が消えていれば通す。ステータスは下書き・講座区分は種類に合わせる', () => {
  for (const [kind, raw] of [['有料講座', PAID], ['無料講座', FREE]] as const) {
    const md = filled(raw).replace(/ステータス：[^\n]*/, 'ステータス：確定');
    const r = checkYokoTab({ kind, course_name: '冬期講習 中3', markdown: md }, raw);
    assert.ok(r.ok, r.ok ? '' : r.message);
    if (r.ok) {
      assert.match(r.value.markdown, /ステータス：下書き/);
      assert.doesNotMatch(r.value.markdown, /ステータス：確定/);
      assert.match(r.value.markdown, new RegExp(`講座区分：${kind}`));
      assert.equal(r.value.title, '冬期講習 中3');
    }
  }
});

test('断る：種類・講座名・節の抜け・案内の残り・ステータスの行なし', () => {
  const md = filled(PAID);
  assert.equal(checkYokoTab({ kind: '有料', course_name: 'x講座', markdown: md }, PAID).ok, false);
  assert.equal(checkYokoTab({ kind: '有料講座', course_name: '', markdown: md }, PAID).ok, false);
  assert.equal(checkYokoTab({ kind: '有料講座', course_name: '有料講座テンプレート', markdown: md }, PAID).ok, false);
  const noFee = checkYokoTab({ kind: '有料講座', course_name: '冬期講習', markdown: md.replace(/^## ＜受講料＞.*$/m, '') }, PAID);
  assert.equal(noFee.ok, false);
  if (!noFee.ok) assert.match(noFee.message, /＜受講料＞/);
  assert.equal(checkYokoTab({ kind: '有料講座', course_name: '冬期講習', markdown: templateBody(PAID) }, PAID).ok, false); // 案内が残ったまま
  assert.equal(checkYokoTab({ kind: '有料講座', course_name: '冬期講習', markdown: md.replace(/^.*ステータス：.*$/m, '') }, PAID).ok, false);
});
