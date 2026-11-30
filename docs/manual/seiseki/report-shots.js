// 成績管理「成績表・面談」マニュアルの写真を撮る（架空の生徒・架空の職員）。
// 使い方：架空のデータを作ってからアプリを手元で起動し（成績管理の保存先は設定しない＝ .data/moshi.json を使う）、
//   node --experimental-strip-types docs/manual/seiseki/report-seed.mjs
//   npx next dev -p 3125
//   node docs/manual/seiseki/report-shots.js docs/manual/images http://localhost:3125
// 赤枠と番号は、撮る前に画面の上に重ねて描く（イベント申込管理のマニュアルと同じ。annotate.py は使わない）。
// 何も書き込まないので、撮り直すときにデータを作り直す必要はない。
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.argv[2];
const BASE = process.argv[3] || 'http://localhost:3125';
const W = 1600;
const SIDE = 236; // 左のメニューの幅

async function mark(page, marks) {
  for (const [target, n, pad = 4] of marks) {
    const loc = typeof target === 'string' ? page.locator(target).first() : target;
    const b = await loc.boundingBox();
    if (!b) throw new Error('no box: ' + target);
    await page.evaluate(({ b, n, pad }) => {
      const sx = window.scrollX, sy = window.scrollY;
      const f = document.createElement('div');
      f.className = 'manual-mark';
      f.style.cssText = `position:absolute;z-index:9999;pointer-events:none;box-sizing:border-box;left:${b.x + sx - pad}px;top:${b.y + sy - pad}px;width:${b.width + pad * 2}px;height:${b.height + pad * 2}px;border:2.5px solid #e0262f;border-radius:6px;`;
      const c = document.createElement('div');
      c.className = 'manual-mark';
      c.textContent = String(n);
      c.style.cssText = `position:absolute;z-index:10000;pointer-events:none;left:${Math.max(2, b.x + sx - pad - 11)}px;top:${Math.max(2, b.y + sy - pad - 11)}px;width:22px;height:22px;border-radius:50%;background:#e0262f;color:#fff;font:700 13px/22px sans-serif;text-align:center;`;
      document.body.append(f, c);
    }, { b, n, pad });
  }
}
async function unmark(page) {
  await page.evaluate(() => document.querySelectorAll('.manual-mark').forEach((e) => e.remove()));
}
// top の要素の上から bottom の要素の下まで（x は左のメニューの右から）。ページ全体の座標で返す
async function band(page, top, bottom, { x = SIDE, padTop = 14, padBottom = 16, right = W } = {}) {
  const sy = await page.evaluate(() => window.scrollY);
  const t = await page.locator(top).first().boundingBox();
  const b = await page.locator(bottom).first().boundingBox();
  const y = Math.max(0, t.y + sy - padTop);
  return { x, y, width: right - x, height: b.y + sy + b.height + padBottom - y };
}
// VIDEO=1 のときは赤枠を描かずに撮り、枠の位置を <名前>.json（写真の左上からの CSS の px。動画の slides.html が読む）に書く。
// video：動画だけで使う枠（マニュアルの写真には描かない）
const VIDEO = !!process.env.VIDEO;
async function boxOf(page, target, pad) {
  const loc = typeof target === 'string' ? page.locator(target).first() : target;
  const b = await loc.boundingBox();
  if (!b) throw new Error('no box: ' + target);
  const sy = await page.evaluate(() => window.scrollY);
  return { x: b.x - pad, y: b.y + sy - pad, w: b.width + pad * 2, h: b.height + pad * 2 };
}
async function shot(page, name, marks, clip, video = []) {
  await page.waitForTimeout(300);
  if (VIDEO) {
    const boxes = [];
    for (const [t, n, pad = 4] of [...marks, ...video]) {
      const b = await boxOf(page, t, pad);
      boxes.push({ n, x: Math.round(b.x - clip.x), y: Math.round(b.y - clip.y), w: Math.round(b.w), h: Math.round(b.h) });
    }
    fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ w: Math.round(clip.width), h: Math.round(clip.height), boxes }, null, 1));
  } else {
    await mark(page, marks);
  }
  await page.screenshot({ path: `${OUT}/${name}.png`, clip, fullPage: true });
  await unmark(page);
  console.log('shot', name);
}
async function open(page, path) {
  await page.goto(BASE + path, { waitUntil: 'networkidle' });
  await page.waitForSelector('.ms-bar');
  await page.click('.ms-kind button:has-text("本番レベル模試")');
  await page.selectOption('.ms-bar label:nth-child(1) select', 'exam-2026-11');
  await page.waitForTimeout(500);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: 1000 }, deviceScaleFactor: 2, locale: 'ja-JP', acceptDownloads: true });
  // 架空の職員（小中等部）。手元（SESSION_SECRET なし）では Cookie に名前と部門をそのまま入れればよい
  await ctx.addCookies([{ name: 'chishokan_session', value: Buffer.from(JSON.stringify({ name: '智翔 花子', campus: '小中等部' })).toString('base64'), domain: new URL(BASE).hostname, path: '/' }]);
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '.env-banner { display: none !important; } input { caret-color: transparent; }';
      document.head.appendChild(st);
    });
  });
  const page = await ctx.newPage();
  // 印刷の画面は開かない（写真には要らない）
  await page.addInitScript(() => { window.print = () => {}; });

  // ===== 成績表・順位表 =====
  await open(page, '/moshi/report');
  await page.selectOption('.ms-bar label:nth-child(2) select', '');
  await page.click('.ms-toolbar .ms-seg button:has-text("順位表")');
  await shot(page, 'seiseki_rp_01_screen', [
    ['a.nav-item[href="/moshi/report"]', 1, 2],
    ['.ms-kind', 2, 4],
    ['.ms-bar label:nth-child(1) select', 3, 4],
    ['.ms-bar label:nth-child(2) select', 4, 4],
    ['.ms-body > .ms-toolbar .ms-seg', 5, 4],
  ], { x: 0, y: 0, width: W, height: 470 });

  // 順位表（日野校）
  await page.selectOption('.ms-bar label:nth-child(2) select', '日野校');
  await page.waitForTimeout(400);
  await shot(page, 'seiseki_rp_02_rank', [
    ['.ms-sheet .ms-toolbar button:has-text("印刷する")', 1, 4],
    ['.ms-sheet .ms-toolbar button:has-text("CSV で書き出す")', 2, 4],
    ['table.ms-rank thead th:nth-child(2)', 3, 2],
    ['table.ms-rank tfoot tr', 4, 2],
    ['.ms-sheet p.ms-fine >> nth=-1', 5, 3],
    ['.ms-sheet .ms-toolbar .ms-seg', 6, 4],
  ], await band(page, '.ms-body > .ms-toolbar', '.ms-sheet p.ms-fine >> nth=-1'));

  // 平均点（すべての校舎）
  await page.selectOption('.ms-bar label:nth-child(2) select', '');
  await page.click('.ms-body > .ms-toolbar .ms-seg button:has-text("平均点")');
  await page.waitForTimeout(400);
  await shot(page, 'seiseki_rp_03_avg', [
    ['table.ms-avg', 1, 4],
    ['.ms-avg-topics', 2, 6],
    ['.ms-avg-topics td.ms-low', 3, 2],
  ], await band(page, '.ms-body > .ms-toolbar', '.ms-sheet p.ms-fine >> nth=-1'));

  // 個人成績表（日野校）
  await page.selectOption('.ms-bar label:nth-child(2) select', '日野校');
  await page.click('.ms-body > .ms-toolbar .ms-seg button:has-text("個人成績表")');
  await page.waitForTimeout(800);
  await shot(page, 'seiseki_rp_04_cards', [
    ['.ms-cards-tab .ms-toolbar button.ms-btn >> nth=0', 1, 4],
    ['.ms-cards-tab .ms-toolbar button:has-text("すべて選ぶ")', 2, 4],
    ['.ms-cards-tab .ms-toolbar button:has-text("すべて外す")', 3, 4],
    ['.ms-pick li:nth-child(4) input[type=checkbox]', 4, 3],
    ['.ms-pick li:nth-child(2) button', 5, 2],
    ['.ms-preview', 6, 4],
  ], await band(page, '.ms-body > .ms-toolbar', '.ms-preview'));

  // 印刷される個人成績表（A4 横）：0002 の1人だけを印刷に回し、印刷の見た目で撮る
  await page.click('.ms-cards-tab .ms-toolbar button:has-text("すべて外す")');
  await page.check('.ms-pick li:nth-child(2) input[type=checkbox]');
  await page.click('.ms-cards-tab .ms-toolbar button.ms-btn >> nth=0');
  await page.waitForTimeout(600);
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 1123, height: 794 });
  await page.waitForTimeout(800);
  const sheet = page.locator('.ms-print-only .ms-page').first();
  await sheet.screenshot({ path: `${OUT}/seiseki_rp_05_sheet.png` });
  if (VIDEO) {
    // 成績表は左・中・右の3つの段で見せる（1 左：得点表と志望校判定／2 中：分布・バランス・設問別／3 右：推移・前回との比較・ポイント）
    const b = await sheet.boundingBox();
    const w = Math.round(b.width), h = Math.round(b.height);
    const c = [0, 0.335, 0.665, 1].map((r) => Math.round(w * r));
    fs.writeFileSync(`${OUT}/seiseki_rp_05_sheet.json`, JSON.stringify({ w, h, boxes: [1, 2, 3].map((n) => ({ n, x: c[n - 1], y: 0, w: c[n] - c[n - 1], h })) }, null, 1));
  }
  console.log('shot seiseki_rp_05_sheet');
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: W, height: 1000 });

  // 県一斉模試の一覧
  await open(page, '/moshi/report');
  await page.click('.ms-kind button:has-text("県一斉模試")');
  await page.waitForTimeout(500);
  await page.selectOption('.ms-bar label:nth-child(2) select', '日野校');
  await page.waitForTimeout(500);
  await shot(page, 'seiseki_rp_06_ken', [
    ['.ms-kind .ms-seg button:has-text("県一斉模試")', 1, 3],
    ['.ms-bar label:nth-child(1) select', 2, 4],
    ['.ms-body > .ms-toolbar .ms-seg', 3, 4],
  ], await band(page, '.ms-kind', 'table >> nth=-1', { padBottom: 50 }));

  // ===== 面談（個人成績） =====
  await open(page, '/moshi/interview');
  await page.selectOption('.ms-bar label:nth-child(2) select', '日野校');
  await page.waitForTimeout(600);
  await shot(page, 'seiseki_iv_01_screen', [
    ['a.nav-item[href="/moshi/interview"]', 1, 2],
    ['.ms-search', 2, 3],
    ['.ms-pick', 3, 4],
    ['.ms-preview > .ms-toolbar button:has-text("前の生徒")', 4, 3],
    ['.ms-preview > .ms-toolbar button:has-text("大きく表示")', 5, 3],
    ['.ms-preview > .ms-toolbar button:has-text("成績表を印刷")', 6, 3],
    ['.ms-compare', 7, 3],
    ['.kd-tabs', 8, 4],
  ], { x: 0, y: 0, width: W, height: 640 });

  // 今回の成績
  await shot(page, 'seiseki_iv_02_now', [
    ['.kd-subtabs', 1, 4],
    ['table >> text=偏差値グラフ', 2, 4],
  ], await band(page, '.kd-tabs', '.kd-note >> nth=0', { x: 520, padTop: 70, padBottom: 14 }), [
    ['.ms-preview table >> nth=0', 3, 4],
    ['.ms-preview th:has-text("偏差値の差")', 4, 4],
  ]);

  // 設問別得点
  await page.click('.kd-subtabs button:has-text("設問別得点")');
  await page.waitForTimeout(500);
  await shot(page, 'seiseki_iv_03_q', [], await band(page, '.kd-subtabs', '.ms-preview', { x: 520, padTop: 10, padBottom: -2 }), [
    ['.ms-preview table >> nth=0', 1, 4],
  ]);

  // 偏差値の推移
  await page.click('.kd-subtabs button:has-text("教科別偏差値推移")');
  await page.waitForTimeout(800);
  await shot(page, 'seiseki_iv_04_trend', [], await band(page, '.kd-subtabs', '.ms-preview', { x: 520, padTop: 10, padBottom: -2 }), [
    ['.ms-preview table >> nth=0', 1, 4],
    ['.ms-preview svg >> nth=0', 2, 8],
  ]);

  // 志望校判定
  await page.click('.kd-tabs button:has-text("志望校判定")');
  await page.waitForTimeout(500);
  await shot(page, 'seiseki_iv_05_judge', [
    ['.kd-judge table >> nth=0', 1, 4],
    ['h3:has-text("志望校情報") + table', 2, 4],
    ['.kd-big >> nth=0', 3, 4],
    ['table:has-text("判定ライン")', 4, 4],
  ], await band(page, '.kd-tabs', '.ms-preview', { x: 520, padTop: 10, padBottom: -2 }));

  // 過去テスト一覧
  await page.click('.kd-tabs button:has-text("過去テスト一覧")');
  await page.waitForTimeout(500);
  await shot(page, 'seiseki_iv_06_past', [
    ['button:has-text("この回を見る") >> nth=0', 1, 3],
  ], await band(page, '.kd-tabs', '.ms-preview', { x: 520, padTop: 10, padBottom: -2 }));

  // 大きく表示
  await page.click('.kd-tabs button:has-text("成績一覧")');
  await page.click('.kd-subtabs button:has-text("今回の成績")');
  await page.click('.ms-preview > .ms-toolbar button:has-text("大きく表示")');
  await page.waitForTimeout(800);
  await shot(page, 'seiseki_iv_07_big', [
    ['.ms-preview > .ms-toolbar button:has-text("一覧に戻る")', 1, 3],
  ], { x: 0, y: 0, width: W, height: 760 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // 県一斉模試の面談
  await page.click('.ms-kind button:has-text("県一斉模試")');
  await page.waitForTimeout(800);
  await shot(page, 'seiseki_iv_08_ken', [
    ['.ms-kind .ms-seg button:has-text("県一斉模試")', 1, 3],
    ['.ms-bar label:nth-child(1) select', 2, 4],
  ], { x: SIDE, y: 80, width: W - SIDE, height: 760 });

  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
