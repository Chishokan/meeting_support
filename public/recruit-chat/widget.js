/*
 * 智翔館 採用チャット（採用サイト・募集ページの右下に出る「AIに質問」の窓）
 *
 * 採用サイト（WordPress）のページに、次の1行を足すと出る：
 *   <script src="https://meeting-support.vercel.app/recruit-chat/widget.js" defer></script>
 * 付けられる設定（どれも省略可）：
 *   data-page="toshin|teacher|red-hiu|parttime|mid|new"  どのページか（省略するとURLから決める）
 *   data-position="right|left"                           出す側（既定 right）
 *   data-bottom="16"                                     下からの位置（px）。ページのボタンと重なるときに上げる
 *   data-bottom-mobile="16"                              スマホ（幅640px未満）での下からの位置（px）
 *
 * 中身はページの見た目の決まり（テーマのCSS）の影響を受けないよう、Shadow DOM の中に作る。
 * 送った質問とAIの答えは、このタブを閉じるまでブラウザ（sessionStorage）に残る。サーバには会話ログとして残る。
 */
(function () {
  'use strict';
  if (window.__chishokanRecruitChat) return;
  window.__chishokanRecruitChat = true;

  var script =
    document.currentScript ||
    document.querySelector('script[data-recruit-chat]') ||
    document.querySelector('script[src*="/recruit-chat/widget.js"]');
  if (!script) return;

  var ORIGIN = new URL(script.src, location.href).origin;
  var API = ORIGIN + '/api/recruit-chat';
  var LINE_URL = 'https://line.me/R/ti/p/@271yqsvj';
  var STORE_KEY = 'chishokanRecruitChat:v1';
  var SHO_KEY = 'chishokanRecruitChat:sho'; // 最後に見たショウの姿（このブラウザに残す。育ったことを1回だけ知らせるため）
  var MAX_CHARS = 400;
  var MAX_TURNS = 10;

  // ---- キャラクター（名前・絵・最初のあいさつ） ----
  // 名前は lib/recruitChat/prompt.ts の CHARACTER.name と同じにする（AIの話し方はそちらで決める）。
  // 絵は黄色いひよこの「ショウ」。頭の青い羽は智翔館のマークの鳥から（元の絵：project-files の recruit-chatbot/character/sho-hiyoko.svg）。
  // みんなの質問に答えた数で、姿が4段階に育つ（ひよこ→わかどり→はばたき→翔。決まりは lib/recruitChat/growth.ts、
  // 絵は public/recruit-chat/sho/lv1〜4.svg と同じ）。いまの姿は /api/recruit-chat/stats に聞く。
  var CHARACTER = {
    name: 'ショウ',
    avatars: [
      // Lv.1 ひよこ
      '<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">' +
        '<path d="M58 32 C 57 21, 67 12, 83 13 C 73 16, 67 22, 66 33 Z" fill="#005D97"/>' +
        '<path d="M46 104 l-4 9 M46 104 l0 10 M46 104 l4 9 M74 104 l-4 9 M74 104 l0 10 M74 104 l4 9" stroke="#EE8A1A" stroke-width="3.4" stroke-linecap="round"/>' +
        '<path d="M24 70 C 12 72, 5 82, 7 96 C 15 95, 22 89, 26 80 Z" fill="#F0B800"/>' +
        '<path d="M95 62 C 98 50, 104 40, 114 33 C 117 45, 112 58, 100 70 Z" fill="#F0B800"/>' +
        '<ellipse cx="60" cy="68" rx="42" ry="40" fill="#FDD000"/>' +
        '<path d="M100.5 58 C 104 86, 86 108, 60 108 C 44 108, 31 101, 24 89 C 33 97, 45 101, 58 100.5 C 82 99.5, 100 83, 100.5 58 Z" fill="#F0C000"/>' +
        '<path d="M29 54 C 34 41, 46 33, 60 32 C 48 37, 39 45, 35 57 Z" fill="#FFFFFF" opacity=".7"/>' +
        '<ellipse cx="47" cy="68" rx="5" ry="6.4" fill="#0E2C44"/>' +
        '<ellipse cx="73" cy="68" rx="5" ry="6.4" fill="#0E2C44"/>' +
        '<circle cx="48.7" cy="65.5" r="1.8" fill="#FFFFFF"/>' +
        '<circle cx="74.7" cy="65.5" r="1.8" fill="#FFFFFF"/>' +
        '<path d="M53 76 Q 60 73 67 76 Q 63.5 84 60 85.5 Q 56.5 84 53 76 Z" fill="#F39A1E" stroke="#D97F12" stroke-width="1.2" stroke-linejoin="round"/>' +
        '<ellipse cx="36.5" cy="80" rx="6" ry="3.6" fill="#F59A6A" opacity=".5"/>' +
        '<ellipse cx="83.5" cy="80" rx="6" ry="3.6" fill="#F59A6A" opacity=".5"/>' +
        '</svg>',
      // Lv.2 わかどり（羽の先としっぽが青くなってきた）
      '<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">' +
        '<path d="M87 90 C 95 91, 101 95, 104 101 C 97 102, 91 100, 85 96 Z" fill="#005D97"/>' +
        '<path d="M57 27 C 55 15, 65 5, 82 6 C 72 10, 66 17, 65 28 Z" fill="#005D97"/>' +
        '<path d="M53 28 C 48 20, 49 11, 57 6 C 54 13, 55 20, 59 28 Z" fill="#005D97"/>' +
        '<path d="M47 102 l-4 9 M47 102 l0 10 M47 102 l4 9 M73 102 l-4 9 M73 102 l0 10 M73 102 l4 9" stroke="#EE8A1A" stroke-width="3.4" stroke-linecap="round"/>' +
        '<path d="M27 62 C 13 64, 4 78, 5 98 C 16 96, 24 88, 29 75 Z" fill="#F0B800"/>' +
        '<path d="M5 98 C 4 90, 6 83, 10 77 C 12 85, 13 91, 17 96 Z" fill="#005D97"/>' +
        '<path d="M93 55 C 97 41, 105 31, 117 24 C 120 38, 114 52, 99 65 Z" fill="#F0B800"/>' +
        '<path d="M117 24 C 119 31, 118 38, 115 45 C 112 39, 110 34, 107 30 Z" fill="#005D97"/>' +
        '<ellipse cx="60" cy="65" rx="38" ry="41" fill="#FDD000"/>' +
        '<path d="M96.5 56 C 99 84, 84 106, 60 106 C 45 106, 33 99, 27 87 C 35 95, 46 99, 58 98.5 C 80 97.5, 96 81, 96.5 56 Z" fill="#F0C000"/>' +
        '<path d="M30 50 C 35 37, 46 29, 60 28 C 48 33, 40 41, 36 53 Z" fill="#FFFFFF" opacity=".7"/>' +
        '<ellipse cx="47" cy="63" rx="5" ry="6.4" fill="#0E2C44"/>' +
        '<ellipse cx="73" cy="63" rx="5" ry="6.4" fill="#0E2C44"/>' +
        '<circle cx="48.7" cy="60.5" r="1.8" fill="#FFFFFF"/>' +
        '<circle cx="74.7" cy="60.5" r="1.8" fill="#FFFFFF"/>' +
        '<path d="M53 71 Q 60 68 67 71 Q 63.5 79 60 80.5 Q 56.5 79 53 71 Z" fill="#F39A1E" stroke="#D97F12" stroke-width="1.2" stroke-linejoin="round"/>' +
        '<ellipse cx="37" cy="75" rx="6" ry="3.6" fill="#F59A6A" opacity=".5"/>' +
        '<ellipse cx="83" cy="75" rx="6" ry="3.6" fill="#F59A6A" opacity=".5"/>' +
        '</svg>',
      // Lv.3 はばたき（羽が青くそろって、飛ぶ練習中）
      '<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">' +
        '<path d="M42 114 h8 M56 116 h8 M70 114 h8" stroke="#B9CBDA" stroke-width="2.4" stroke-linecap="round"/>' +
        '<path d="M85 87 C 93 88, 99 92, 102 98 C 95 99, 89 97, 83 93 Z" fill="#005D97"/>' +
        '<path d="M56 25 C 54 12, 65 2, 83 3 C 72 8, 66 15, 64 26 Z" fill="#005D97"/>' +
        '<path d="M52 26 C 46 18, 47 8, 56 3 C 53 10, 54 18, 58 26 Z" fill="#005D97"/>' +
        '<path d="M30 60 C 20 50, 12 36, 6 20 C 20 24, 31 36, 37 50 Z" fill="#005D97"/>' +
        '<path d="M28 54 C 21 46, 16 38, 12 28 M33 50 C 27 42, 22 35, 19 27" fill="none" stroke="#3C8BC4" stroke-width="2" stroke-linecap="round"/>' +
        '<path d="M90 60 C 100 50, 108 36, 114 20 C 100 24, 89 36, 83 50 Z" fill="#005D97"/>' +
        '<path d="M92 54 C 99 46, 104 38, 108 28 M87 50 C 93 42, 98 35, 101 27" fill="none" stroke="#3C8BC4" stroke-width="2" stroke-linecap="round"/>' +
        '<path d="M49 99 l-3 7 M49 99 l1 8 M71 99 l-1 8 M71 99 l3 7" stroke="#EE8A1A" stroke-width="3.2" stroke-linecap="round"/>' +
        '<ellipse cx="60" cy="63" rx="36" ry="39" fill="#FDD000"/>' +
        '<path d="M94.5 55 C 97 81, 83 102, 60 102 C 46 102, 34 95, 28 84 C 36 92, 46 95.5, 58 95 C 79 94, 94 79, 94.5 55 Z" fill="#F0C000"/>' +
        '<path d="M32 48 C 37 36, 47 28, 60 27 C 49 32, 41 40, 37 51 Z" fill="#FFFFFF" opacity=".7"/>' +
        '<ellipse cx="48" cy="61" rx="4.8" ry="6.2" fill="#0E2C44"/>' +
        '<ellipse cx="72" cy="61" rx="4.8" ry="6.2" fill="#0E2C44"/>' +
        '<circle cx="49.6" cy="58.6" r="1.8" fill="#FFFFFF"/>' +
        '<circle cx="73.6" cy="58.6" r="1.8" fill="#FFFFFF"/>' +
        '<path d="M53.5 69 Q 60 66 66.5 69 Q 63.5 77 60 78.5 Q 56.5 77 53.5 69 Z" fill="#F39A1E" stroke="#D97F12" stroke-width="1.2" stroke-linejoin="round"/>' +
        '<ellipse cx="38" cy="73" rx="5.6" ry="3.4" fill="#F59A6A" opacity=".5"/>' +
        '<ellipse cx="82" cy="73" rx="5.6" ry="3.4" fill="#F59A6A" opacity=".5"/>' +
        '</svg>',
      // Lv.4 翔（マークの鳥のように、空を翔ぶ）
      '<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">' +
        '<path d="M6 120 C 20 98, 100 98, 114 120 Z" fill="#FDD000" opacity=".35"/>' +
        '<path d="M49 92 Q 51 107 60 112 Q 69 107 71 92 Z" fill="#005D97"/>' +
        '<path d="M60 96 L 60 109 M55 96 L 54 105 M65 96 L 66 105" stroke="#3C8BC4" stroke-width="1.6" stroke-linecap="round"/>' +
        '<path d="M47 60 C 39 44, 24 32, 3 26 C 7 34, 11 38, 15 41 C 9 42, 5 44, 3 47 C 9 50, 15 51, 21 51 C 15 54, 11 57, 9 61 C 21 66, 34 70, 47 70 Z" fill="#005D97"/>' +
        '<path d="M42 58 C 34 47, 24 40, 13 35 M40 64 C 30 59, 22 56, 13 55" fill="none" stroke="#3C8BC4" stroke-width="2" stroke-linecap="round"/>' +
        '<path d="M73 60 C 81 44, 96 32, 117 26 C 113 34, 109 38, 105 41 C 111 42, 115 44, 117 47 C 111 50, 105 51, 99 51 C 105 54, 109 57, 111 61 C 99 66, 86 70, 73 70 Z" fill="#005D97"/>' +
        '<path d="M78 58 C 86 47, 96 40, 107 35 M80 64 C 90 59, 98 56, 107 55" fill="none" stroke="#3C8BC4" stroke-width="2" stroke-linecap="round"/>' +
        '<path d="M56 35 C 54 22, 65 12, 83 13 C 72 18, 66 25, 64 36 Z" fill="#005D97"/>' +
        '<path d="M52 36 C 46 28, 47 18, 56 13 C 53 20, 54 28, 58 36 Z" fill="#005D97"/>' +
        '<ellipse cx="60" cy="67" rx="30" ry="32" fill="#FDD000"/>' +
        '<path d="M88.5 61 C 90 83, 78 99, 60 99 C 48 99, 39 94, 34 85 C 40 91, 49 93.5, 58 93 C 75 92, 88 80, 88.5 61 Z" fill="#F0C000"/>' +
        '<path d="M37 54 C 41 44, 50 37, 60 36 C 51 40, 45 47, 42 56 Z" fill="#FFFFFF" opacity=".7"/>' +
        '<path d="M44 65 Q 49 59 54 65" fill="none" stroke="#0E2C44" stroke-width="3.2" stroke-linecap="round"/>' +
        '<path d="M66 65 Q 71 59 76 65" fill="none" stroke="#0E2C44" stroke-width="3.2" stroke-linecap="round"/>' +
        '<path d="M54 71 Q 60 68.5 66 71 Q 63 78 60 79.5 Q 57 78 54 71 Z" fill="#F39A1E" stroke="#D97F12" stroke-width="1.2" stroke-linejoin="round"/>' +
        '<ellipse cx="42" cy="74" rx="5" ry="3" fill="#F59A6A" opacity=".55"/>' +
        '<ellipse cx="78" cy="74" rx="5" ry="3" fill="#F59A6A" opacity=".55"/>' +
        '</svg>',
    ],
    greeting:
      'こんにちは、ショウです。智翔館のお仕事のこと、気軽に聞いてくださいね。' +
      '仕事の中身・時給・研修・見学など、募集ページの内容をもとに、AIのわたしがお答えします。',
  };

  function attr(name, def) {
    var v = script.getAttribute(name);
    return v == null || v === '' ? def : v;
  }
  function detectPage(p) {
    if (/\/recruit\/lp\/toshin\b/.test(p)) return 'toshin';
    if (/\/recruit\/lp\/teacher\b/.test(p)) return 'teacher';
    if (/\/recruit\/lp\/red-hiu\b/.test(p)) return 'red-hiu';
    if (/\/recruit\/parttime\b/.test(p)) return 'parttime';
    if (/\/recruit\/mid\b/.test(p)) return 'mid';
    if (/\/recruit\/new\b/.test(p)) return 'new';
    return 'site';
  }
  var PAGE = attr('data-page', detectPage(location.pathname));
  var SIDE = attr('data-position', 'right') === 'left' ? 'left' : 'right';
  var BOTTOM = parseInt(attr('data-bottom', '16'), 10) || 16;
  var BOTTOM_MOBILE = parseInt(attr('data-bottom-mobile', String(BOTTOM)), 10) || BOTTOM;

  var QUICK = {
    toshin: ['授業はしますか？', '時給と勤務時間は？', '大学の授業と両立できますか？', '見学はできますか？'],
    teacher: ['教員免許はいりますか？', '3つの働き方のちがいは？', '週に何回くらい働きますか？', '見学はできますか？'],
    'red-hiu': ['いつから働けますか？', 'パートとフルタイムのちがいは？', '教えた経験がなくても大丈夫？', '応募のしかたは？'],
    mid: ['未経験でも大丈夫ですか？', '給与と休日は？', '夜に面談できますか？', 'UIJターンの住まいは？'],
    'new': ['初任給と休日は？', 'どんな職種がありますか？', '転勤はありますか？', '選考の流れは？'],
    parttime: ['どんなアルバイトがありますか？', '未経験でも大丈夫ですか？', '時給はいくらですか？', '見学はできますか？'],
    site: ['どんな仕事がありますか？', '未経験でも大丈夫ですか？', '正社員の募集はありますか？', '見学はできますか？'],
  };
  var quick = QUICK[PAGE] || QUICK.site;

  // ---- 計測（採用サイトの Googleタグマネージャー → GA4 に送る。無ければ何もしない） ----
  function track(name, extra) {
    try {
      window.dataLayer = window.dataLayer || [];
      var ev = { event: name, recruit_chat_page: PAGE };
      if (extra) for (var k in extra) ev[k] = extra[k];
      window.dataLayer.push(ev);
    } catch (e) {}
  }

  // ---- 会話の保存（このタブの中だけ） ----
  var state = { open: false, messages: [] };
  try {
    var saved = JSON.parse(sessionStorage.getItem(STORE_KEY) || 'null');
    if (saved && Array.isArray(saved.messages)) state = { open: !!saved.open, messages: saved.messages.slice(-2 * MAX_TURNS) };
  } catch (e) {}
  function persist() {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  // ---- ショウの育ち具合（みんなの質問に答えた数。サーバの /api/recruit-chat/stats から） ----
  var growth = null; // { level, name, answered, next, toNext, levels }
  var sho = { level: 1, seen: 0 };
  try {
    var savedSho = JSON.parse(localStorage.getItem(SHO_KEY) || 'null');
    if (savedSho && savedSho.seen >= 1 && savedSho.seen <= CHARACTER.avatars.length) sho = { level: savedSho.seen, seen: savedSho.seen };
  } catch (e) {}
  var levelUpPending = 0; // 前に来たときより育っていたら、その姿（窓を開いたときに1回だけ知らせる）
  function rememberSeen(level) {
    sho.seen = level;
    try {
      localStorage.setItem(SHO_KEY, JSON.stringify({ seen: level }));
    } catch (e) {}
  }
  function growthAt(answered) {
    var lv = growth.levels;
    var i = 0;
    while (i + 1 < lv.length && answered >= lv[i + 1].from) i++;
    var nxt = lv[i + 1];
    return {
      level: lv[i].level,
      name: lv[i].name,
      answered: answered,
      next: nxt ? nxt.from : null,
      toNext: nxt ? nxt.from - answered : 0,
      levels: lv,
    };
  }

  // ---- 見た目 ----
  var host = document.createElement('div');
  host.setAttribute('data-chishokan-recruit-chat', '');
  host.style.all = 'initial';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  var NAVY = '#0E2C44';
  var YELLOW = '#F9CC01';
  var css =
    ':host{all:initial}' +
    '*{box-sizing:border-box;font-family:"Noto Sans JP","Hiragino Kaku Gothic ProN","Hiragino Sans",Meiryo,sans-serif;letter-spacing:0;line-height:1.6}' +
    '.launch{position:fixed;' + SIDE + ':16px;bottom:' + BOTTOM + 'px;z-index:2147483000;display:flex;align-items:center;gap:8px;' +
    'padding:6px 16px 6px 6px;border:2px solid ' + YELLOW + ';border-radius:999px;background:' + NAVY + ';color:#fff;font-size:15px;font-weight:700;' +
    'box-shadow:0 6px 20px rgba(14,44,68,.35);cursor:pointer}' +
    '.launch:hover{filter:brightness(1.12)}.launch:focus-visible{outline:3px solid ' + YELLOW + ';outline-offset:3px}' +
    '.launch .dot{width:8px;height:8px;border-radius:50%;background:' + YELLOW + ';margin-left:2px}' +
    '.ava{flex:none;display:flex;align-items:center;justify-content:center;border-radius:50%;background:#fff;overflow:hidden}' +
    '.ava svg{width:94%;height:94%}' +
    '.launch .ava{width:34px;height:34px}.head .ava{width:44px;height:44px}' +
    '.head .lv{font-size:11px;font-weight:700;color:' + YELLOW + ';border:1px solid ' + YELLOW + ';border-radius:4px;padding:0 5px;margin-left:6px;vertical-align:1px}' +
    '.grow{margin:-4px 0 12px 38px;font-size:11.5px;color:#4a5a68;line-height:1.5}' +
    '.grow .bar{height:6px;margin:4px 0 2px;background:#e3e8ed;border-radius:3px;overflow:hidden}' +
    '.grow .bar i{display:block;height:100%;background:' + YELLOW + ';border-radius:3px}' +
    '.msg.up{border-color:' + YELLOW + ';background:#fffbe6}' +
    '.panel{position:fixed;' + SIDE + ':16px;bottom:' + BOTTOM + 'px;z-index:2147483001;width:380px;max-width:calc(100vw - 32px);' +
    'height:600px;max-height:calc(100vh - ' + (BOTTOM + 16) + 'px);display:flex;flex-direction:column;background:#fff;color:#1f2a33;' +
    'border-radius:16px;overflow:hidden;box-shadow:0 12px 40px rgba(14,44,68,.3)}' +
    '.head{display:flex;align-items:center;gap:10px;padding:12px 12px 12px 16px;background:' + NAVY + ';color:#fff}' +
    '.head .t{flex:1;min-width:0}.head .t b{display:block;font-size:15px}.head .t small{display:block;font-size:11.5px;opacity:.85}' +
    '.head .badge{font-size:11px;font-weight:700;color:' + NAVY + ';background:' + YELLOW + ';border-radius:4px;padding:1px 6px;margin-left:6px;vertical-align:1px}' +
    '.x{border:0;background:transparent;color:#fff;font-size:22px;line-height:1;width:36px;height:36px;border-radius:8px;cursor:pointer}' +
    '.x:hover{background:rgba(255,255,255,.12)}.x:focus-visible{outline:2px solid ' + YELLOW + '}' +
    '.log{flex:1;overflow-y:auto;padding:14px 14px 6px;background:#f5f7f9}' +
    '.msg{max-width:88%;margin:0 0 10px;padding:9px 12px;border-radius:14px;font-size:14px;white-space:normal;word-break:break-word}' +
    '.row{display:flex;align-items:flex-start;gap:8px}.row .ava{width:30px;height:30px;border:1px solid #e3e8ed}.row .msg{max-width:calc(100% - 46px)}' +
    '.bot{background:#fff;border:1px solid #e3e8ed;border-top-left-radius:4px}' +
    '.me{margin-left:auto;background:' + NAVY + ';color:#fff;border-top-right-radius:4px}' +
    '.msg a{color:#0b63b6;text-decoration:underline}.me a{color:#fff}' +
    '.typing{color:#6b7783}' +
    '.chips{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 10px}' +
    '.chip{border:1px solid ' + NAVY + ';background:#fff;color:' + NAVY + ';border-radius:999px;padding:6px 11px;font-size:13px;cursor:pointer}' +
    '.chip:hover{background:#eef3f7}.chip:focus-visible{outline:2px solid ' + YELLOW + '}' +
    '.form{display:flex;gap:8px;padding:10px 12px 8px;border-top:1px solid #e3e8ed;background:#fff}' +
    '.form textarea{flex:1;resize:none;height:44px;max-height:110px;padding:10px 12px;border:1px solid #c9d3dc;border-radius:10px;font-size:16px;color:#1f2a33;background:#fff}' +
    '.form textarea:focus{outline:2px solid ' + NAVY + ';outline-offset:0;border-color:transparent}' +
    '.send{border:0;border-radius:10px;padding:0 14px;background:' + NAVY + ';color:#fff;font-size:14px;font-weight:700;cursor:pointer}' +
    '.send:disabled{opacity:.45;cursor:default}' +
    '.foot{padding:0 12px 10px;background:#fff}' +
    '.line{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;padding:9px;border-radius:10px;background:#06C755;color:#fff;' +
    'font-size:14px;font-weight:700;text-decoration:none}' +
    '.line:hover{filter:brightness(1.05)}' +
    '.note{margin:6px 2px 0;font-size:11px;color:#6b7783;line-height:1.5}' +
    '@media (max-width:639px){.launch{bottom:' + BOTTOM_MOBILE + 'px}' +
    '.panel{' + SIDE + ':0;bottom:0;width:100%;max-width:100%;height:85vh;max-height:85vh;border-radius:16px 16px 0 0}}' +
    '[hidden]{display:none!important}';

  function avatar() {
    return '<span class="ava">' + CHARACTER.avatars[sho.level - 1] + '</span>';
  }

  root.innerHTML =
    '<style>' + css + '</style>' +
    '<button class="launch" type="button" aria-haspopup="dialog" aria-expanded="false">' + avatar() + '<span>AIに質問</span><span class="dot"></span></button>' +
    '<section class="panel" role="dialog" aria-label="智翔館の採用についての質問窓口（AIの' + CHARACTER.name + '）" hidden>' +
    '<div class="head">' + avatar() + '<div class="t"><b>' + CHARACTER.name + '<span class="badge">AI</span><span class="lv" hidden></span></b><small>智翔館の採用について、AIがお答えします</small></div>' +
    '<button class="x" type="button" aria-label="閉じる">×</button></div>' +
    '<div class="log" aria-live="polite"></div>' +
    '<form class="form"><textarea rows="1" maxlength="' + MAX_CHARS + '" placeholder="気になることを入力してください" aria-label="質問"></textarea>' +
    '<button class="send" type="submit">送信</button></form>' +
    '<div class="foot"><a class="line" href="' + LINE_URL + '" target="_blank" rel="noopener">採用LINEで担当に相談する</a>' +
    '<p class="note">AIの答えはまちがうことがあります。正確な条件は面談でご確認ください。お名前や連絡先は書かないでください。</p></div>' +
    '</section>';

  var $ = function (s) { return root.querySelector(s); };
  var launch = $('.launch');
  var panel = $('.panel');
  var log = $('.log');
  var form = $('.form');
  var input = $('textarea');
  var sendBtn = $('.send');
  var busy = false;

  // ---- 文の表示（HTMLとしては入れない。URLと電話番号だけリンクにする） ----
  function esc(s) {
    return s.replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function render(text) {
    var t = esc(text.replace(/\*\*/g, '').replace(/^#+\s*/gm, ''));
    t = t.replace(/https?:\/\/[^\s<>"'）)」、。]+/g, function (u) {
      return '<a href="' + u + '" target="_blank" rel="noopener">' + u + '</a>';
    });
    t = t.replace(/0120-41-1976/g, '<a href="tel:0120411976">0120-41-1976</a>');
    return t.replace(/\n/g, '<br>');
  }
  function bubble(role, text) {
    var d = document.createElement('div');
    d.className = 'msg ' + (role === 'user' ? 'me' : 'bot');
    d.innerHTML = render(text);
    if (role === 'user') {
      log.appendChild(d);
    } else {
      // AIの吹き出しは、左にキャラクターの顔を付ける
      var row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = avatar();
      row.appendChild(d);
      log.appendChild(row);
    }
    return d;
  }
  function scrollDown() {
    log.scrollTop = log.scrollHeight;
  }
  function draw() {
    log.innerHTML = '';
    bubble('assistant', CHARACTER.greeting);
    drawGrowth();
    if (levelUpPending) {
      bubble('assistant', 'みなさんが質問してくれたおかげで、「' + growth.name + '」に育ちました。これからも、気軽に聞いてくださいね。').classList.add('up');
      rememberSeen(levelUpPending);
      levelUpPending = 0;
    }
    if (!state.messages.length) {
      var chips = document.createElement('div');
      chips.className = 'chips';
      quick.forEach(function (q) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip';
        b.textContent = q;
        b.addEventListener('click', function () { ask(q, true); });
        chips.appendChild(b);
      });
      log.appendChild(chips);
    }
    state.messages.forEach(function (m) { bubble(m.role, m.content); });
    scrollDown();
  }

  // 育ち具合の一行（あいさつのすぐ下）。サーバから聞けなかったときは出さない
  function drawGrowth() {
    var old = log.querySelector('.grow');
    if (!growth) {
      if (old) old.remove();
      return;
    }
    var g = growth;
    var d = old || document.createElement('div');
    d.className = 'grow';
    if (g.next === null) {
      d.textContent = 'みなさんの質問のおかげで、空を翔べるようになりました（Lv.' + g.level + ' ' + g.name + '）';
    } else {
      var from = g.levels[g.level - 1].from;
      var pct = Math.max(4, Math.min(100, Math.round(((g.answered - from) / (g.next - from)) * 100)));
      d.innerHTML =
        'みなさんの質問で育っています（Lv.' + g.level + ' ' + esc(g.name) + '）' +
        '<div class="bar" role="progressbar" aria-label="次の姿まで" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + pct + '%"></i></div>' +
        '次の姿まで あと' + g.toNext + '問';
    }
    if (!old) {
      var first = log.firstChild;
      if (first && first.nextSibling) log.insertBefore(d, first.nextSibling);
      else log.appendChild(d);
    }
  }

  // 姿を変える（ボタン・窓の頭・吹き出しの顔を、いまの姿の絵にする）
  function setLevel(level) {
    if (!(level >= 1 && level <= CHARACTER.avatars.length)) return;
    sho.level = level;
    var all = root.querySelectorAll('.ava');
    for (var i = 0; i < all.length; i++) all[i].innerHTML = CHARACTER.avatars[level - 1];
    var lv = $('.head .lv');
    if (growth) {
      lv.textContent = 'Lv.' + level;
      lv.hidden = false;
    }
  }

  function loadGrowth() {
    if (!window.fetch) return;
    fetch(ORIGIN + '/api/recruit-chat/stats', { credentials: 'omit', mode: 'cors' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (j) {
        if (!j || !j.ok || !Array.isArray(j.levels) || !j.levels.length) return;
        growth = j;
        // 前に来たときより育っていたら、窓を開いたときに知らせる（はじめての人には知らせない）
        if (sho.seen && j.level > sho.seen) levelUpPending = j.level;
        else rememberSeen(j.level);
        setLevel(j.level);
        if (state.open && !levelUpPending) drawGrowth();
        else if (state.open) draw();
      })
      .catch(function () {});
  }

  function setOpen(open) {
    state.open = open;
    persist();
    panel.hidden = !open;
    launch.hidden = open;
    launch.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      draw();
      setTimeout(function () { input.focus(); }, 0);
    } else {
      launch.focus();
    }
  }

  function turns() {
    return state.messages.filter(function (m) { return m.role === 'user'; }).length;
  }

  function ask(text, fromChip) {
    text = (text || '').trim();
    if (!text || busy) return;
    if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS);
    if (turns() >= MAX_TURNS) {
      bubble('assistant', 'たくさんのご質問ありがとうございます。続きは採用LINEで担当がお答えします：' + LINE_URL);
      scrollDown();
      return;
    }
    busy = true;
    sendBtn.disabled = true;
    var chips = log.querySelector('.chips');
    if (chips) chips.remove();
    state.messages.push({ role: 'user', content: text });
    persist();
    bubble('user', text);
    var out = bubble('assistant', '…');
    out.classList.add('typing');
    scrollDown();
    track('recruit_chat_send', { recruit_chat_quick: fromChip ? text : '' });

    var answer = '';
    var failed = false;
    var answeredBefore = null; // この質問の前に、みんなの質問に答えた数（サーバが教えてくれたとき）
    fetch(API, {
      method: 'POST',
      // text/plain で送ると、ブラウザの事前確認（CORS のプリフライト）が要らず速い
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ messages: state.messages, page: PAGE }),
      credentials: 'omit',
      mode: 'cors',
    })
      .then(function (res) {
        failed = !res.ok;
        var before = parseInt(res.headers.get('X-Sho-Answered') || '', 10);
        if (!isNaN(before)) answeredBefore = before;
        if (!res.body || !res.body.getReader) {
          return res.text().then(function (t) {
            answer = t;
            out.innerHTML = render(answer);
          });
        }
        var reader = res.body.getReader();
        var dec = new TextDecoder();
        out.classList.remove('typing');
        function pump() {
          return reader.read().then(function (r) {
            if (r.done) {
              answer += dec.decode();
              return;
            }
            answer += dec.decode(r.value, { stream: true });
            out.innerHTML = render(answer);
            scrollDown();
            return pump();
          });
        }
        return pump();
      })
      .catch(function () {
        failed = true;
        if (!answer) answer = 'うまく送れませんでした。通信の状態を確かめて、もう一度お試しください。お急ぎの方は採用LINEへどうぞ：' + LINE_URL;
      })
      .then(function () {
        answer = answer.trim() || 'うまくお答えできませんでした。採用LINEでお問い合わせください：' + LINE_URL;
        out.classList.remove('typing');
        out.innerHTML = render(answer);
        if (failed) {
          // 断られた質問は会話に残さない（もう一度送れるように）
          state.messages.pop();
        } else {
          state.messages.push({ role: 'assistant', content: answer });
          grewWith(answeredBefore);
        }
        persist();
        busy = false;
        sendBtn.disabled = false;
        scrollDown();
      });
  }

  // この質問に答えて育ったら、その場で知らせる（ちょうど次の姿になった1人だけに出る）
  function grewWith(before) {
    if (!growth || before === null) return;
    var g = growthAt(before + 1);
    var grew = g.level > sho.level;
    growth = g;
    if (grew) {
      setLevel(g.level);
      rememberSeen(g.level);
      bubble('assistant', 'いまの質問で、ちょうど「' + g.name + '」に育ちました。聞いてくれて、ありがとうございます。').classList.add('up');
      track('recruit_chat_grow', { recruit_chat_level: g.level });
    }
    drawGrowth();
    scrollDown();
  }

  launch.addEventListener('click', function () {
    setOpen(true);
    track('recruit_chat_open');
  });
  $('.x').addEventListener('click', function () { setOpen(false); });
  root.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.open) setOpen(false);
  });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = input.value;
    input.value = '';
    input.style.height = '';
    ask(v, false);
  });
  input.addEventListener('keydown', function (e) {
    // Enter で送信、Shift+Enter で改行。日本語の変換中（isComposing）は送らない
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      form.requestSubmit ? form.requestSubmit() : sendBtn.click();
    }
  });
  input.addEventListener('input', function () {
    input.style.height = '';
    input.style.height = Math.min(input.scrollHeight + 2, 110) + 'px';
  });
  $('.line').addEventListener('click', function () { track('recruit_chat_line_click'); });

  function mount() {
    document.body.appendChild(host);
    if (state.open) setOpen(true);
    loadGrowth();
  }
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
})();
