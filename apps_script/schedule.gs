/**
 * 智翔館 月間スケジュール — Apps Script（Web アプリ）
 * -------------------------------------------------------
 * 会議DXのダッシュボードのカレンダーに、「月間スケジュール一覧（日付横×部門縦）」の予定を出すための読み出し口。
 * ★読むだけ。スプレッドシートには何も書き込まない。
 * ★会議DXの Code.gs とは別のプロジェクトにする（このスプレッドシートに付ける）。
 *   （Code.gs は知らない action を「会話ログ」に書いてしまうので、そちらには足さない）
 *
 *   - action:'listSchedule' … 各月のタブ（「2026年12月」のような名前）の、画面に見えているとおりの値を返す
 *                              読み取り（部門・区分・日付・時刻の見分け）はアプリ側（lib/scheduleSheet.ts）でする
 *
 * 【読むもの】
 *   各月のタブ … 日付横×部門縦（1つのセルに改行で何件も）。行頭の記号で区分（■●▲◆☆◇★▽・）
 *   ※「マスタ」タブは読まない（月のタブのほうが新しく、広報・開発は月のタブにしか無いため）
 *
 * 【セットアップ手順】
 * 1. スケジュールのスプレッドシート（20260909_月間スケジュール一覧_日付横×部門縦_…）を開き、
 *    拡張機能 → Apps Script を開いて、このファイルの中身を貼り付ける
 * 2. 下の TOKEN を任意の合言葉にする（会議DX・成績管理・イベント申込管理の合言葉とは別にする）
 * 3. デプロイ → 新しいデプロイ → 種類「ウェブアプリ」
 *      次のユーザーとして実行：自分　／　アクセスできるユーザー：全員
 * 4. 出てきたウェブアプリの URL と合言葉を、Vercel の環境変数 SCHEDULE_SCRIPT_URL・SCHEDULE_SCRIPT_TOKEN に入れる
 *    （本番〈Production〉と dev〈Preview〉の両方）→ Vercel で再デプロイ
 *
 * このファイルを直したときは、デプロイを管理 → 編集 → バージョン「新バージョン」で出し直す（URL は変わらない）。
 */

var TOKEN = 'ここを合言葉に変える';
var MONTH_SHEET = /^\d{4}年\d{1,2}月$/;

function doPost(e) {
  try {
    var data = {};
    if (e && e.postData && e.postData.contents) data = JSON.parse(e.postData.contents);
    if (TOKEN && data.token !== TOKEN) return json_({ ok: false, reason: 'invalid_token' });
    if (data.action === 'listSchedule') return json_(listSchedule_());
    return json_({ ok: false, reason: 'unknown_action' });
  } catch (err) {
    return json_({ ok: false, reason: String(err) });
  }
}

function doGet() {
  return json_({ ok: true, service: 'chishokan-schedule' });
}

function listSchedule_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var months = [];
  ss.getSheets().forEach(function (sh) {
    var name = sh.getName();
    if (MONTH_SHEET.test(name)) months.push({ name: name, values: sh.getDataRange().getDisplayValues() });
  });
  return {
    ok: true,
    service: 'chishokan-schedule', // アプリはこの印で、正しい Apps Script を指しているかを確かめる
    months: months,
    fetchedAt: new Date().toISOString(),
  };
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
