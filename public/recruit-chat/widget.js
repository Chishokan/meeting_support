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
  var MAX_CHARS = 400;
  var MAX_TURNS = 10;

  // ---- キャラクター（名前・絵・最初のあいさつ） ----
  // 名前は lib/recruitChat/prompt.ts の CHARACTER.name と同じにする（AIの話し方はそちらで決める）。
  // 絵は智翔館のマークの鳥から作った小鳥「ショウ」（元の絵：project-files の recruit-chatbot/character/sho.svg）。
  var CHARACTER = {
    name: 'ショウ',
    avatar:
      '<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">' +
      '<path d="M57 30 C 56 16, 68 5, 88 7 C 76 11, 68 19, 66 31 Z" fill="#005D97"/>' +
      '<path d="M45 104 l-4 9 M45 104 l0 10 M45 104 l4 9 M75 104 l-4 9 M75 104 l0 10 M75 104 l4 9" stroke="#E0A800" stroke-width="3.2" stroke-linecap="round"/>' +
      '<path d="M24 70 C 12 72, 5 82, 7 96 C 15 95, 22 89, 26 80 Z" fill="#004A78"/><path d="M22 78 C 14 80, 10 86, 10 92" fill="none" stroke="#005D97" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M95 62 C 98 50, 104 40, 114 33 C 117 45, 112 58, 100 70 Z" fill="#004A78"/><path d="M100 58 C 103 50, 107 44, 111 40" fill="none" stroke="#005D97" stroke-width="2" stroke-linecap="round"/>' +
      '<ellipse cx="60" cy="68" rx="42" ry="40" fill="#005D97"/>' +
      '<path d="M29 76 C 29 59, 43 51, 60 51 C 77 51, 91 59, 91 76 C 91 94, 77 105, 60 105 C 43 105, 29 94, 29 76 Z" fill="#FFFFFF"/>' +
      '<ellipse cx="47" cy="70" rx="5" ry="6.4" fill="#0E2C44"/>' +
      '<ellipse cx="73" cy="70" rx="5" ry="6.4" fill="#0E2C44"/>' +
      '<circle cx="48.7" cy="67.5" r="1.8" fill="#FFFFFF"/>' +
      '<circle cx="74.7" cy="67.5" r="1.8" fill="#FFFFFF"/>' +
      '<path d="M54 78 Q 60 75.5 66 78 Q 63 85 60 86.5 Q 57 85 54 78 Z" fill="#FDD000" stroke="#E0A800" stroke-width="1.2" stroke-linejoin="round"/>' +
      '<ellipse cx="38" cy="82" rx="5.5" ry="3.3" fill="#FDD000" opacity=".65"/>' +
      '<ellipse cx="82" cy="82" rx="5.5" ry="3.3" fill="#FDD000" opacity=".65"/>' +
      '</svg>',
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

  var AVATAR = '<span class="ava">' + CHARACTER.avatar + '</span>';

  root.innerHTML =
    '<style>' + css + '</style>' +
    '<button class="launch" type="button" aria-haspopup="dialog" aria-expanded="false">' + AVATAR + '<span>AIに質問</span><span class="dot"></span></button>' +
    '<section class="panel" role="dialog" aria-label="智翔館の採用についての質問窓口（AIの' + CHARACTER.name + '）" hidden>' +
    '<div class="head">' + AVATAR + '<div class="t"><b>' + CHARACTER.name + '<span class="badge">AI</span></b><small>智翔館の採用について、AIがお答えします</small></div>' +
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
      row.innerHTML = AVATAR;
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
        }
        persist();
        busy = false;
        sendBtn.disabled = false;
        scrollDown();
      });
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
  }
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
})();
