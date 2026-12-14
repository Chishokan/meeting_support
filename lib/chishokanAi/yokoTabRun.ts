// 智翔館AI：要項のテンプレートを読む（get_yoko_template）・タブを足す（create_yoko_tab）。サーバ専用。
// 決まりは yokoTab.ts。タブを足すのは apps_script/Code.gs の createYokoTab_。

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { callGas } from './gas';
import { checkYokoTab, templateToolResult, YOKO_KINDS, YOKO_TEMPLATE_FILES, type YokoKind } from './yokoTab';

const s = (v: unknown) => String(v ?? '');

async function readTemplate(root: string, kind: YokoKind): Promise<string> {
  return fs.readFile(path.join(root, YOKO_TEMPLATE_FILES[kind]), 'utf8');
}

export async function runGetYokoTemplate(root: string, input: Record<string, unknown>): Promise<string> {
  const kind = (YOKO_KINDS as readonly string[]).includes(s(input.kind)) ? (s(input.kind) as YokoKind) : null;
  if (!kind) return 'kind は「有料講座」か「無料講座」にしてください。';
  try {
    return templateToolResult(kind, await readTemplate(root, kind));
  } catch {
    return 'テンプレートを読めませんでした。職員にそのことを伝える。';
  }
}

export async function runCreateYokoTab(
  root: string,
  input: Record<string, unknown>,
  ctx: { campus: string; user: string },
  signal?: AbortSignal,
): Promise<{ text: string; made: string }> {
  const kind = (YOKO_KINDS as readonly string[]).includes(s(input.kind)) ? (s(input.kind) as YokoKind) : null;
  if (!kind) return { text: 'kind は「有料講座」か「無料講座」にしてください。', made: '' };
  let template = '';
  try {
    template = await readTemplate(root, kind);
  } catch {
    return { text: 'テンプレートを読めませんでした。職員にそのことを伝える。', made: '' };
  }
  const c = checkYokoTab(input, template);
  if (!c.ok) return { text: c.message, made: '' };
  const v = c.value;
  const j = await callGas({ action: 'createYokoTab', kind: v.kind, title: v.title, markdown: v.markdown, campus: ctx.campus, user: ctx.user }, signal);
  if (j.saved !== 'yokoTab') {
    return { text: `${j.ok ? 'Apps Script が古いため、要項のタブを作れません（管理者に Apps Script の再デプロイを頼んでください）' : `要項のタブを作れませんでした（${s(j.reason) || '通信の失敗'}）`}。職員にそのことを伝える。「作りました」とは書かない。`, made: '' };
  }
  if (!j.ok) {
    const why =
      s(j.reason) === 'docs_service_off'
        ? 'Apps Script で Google Docs API（サービス）が有効になっていません。管理者に、Apps Script の「サービス」に Google Docs API を追加してもらってください'
        : s(j.reason) === 'open_failed'
          ? 'テンプレートのドキュメントを開けませんでした（Apps Script を動かすアカウントに編集の権限が要ります）'
          : s(j.reason) === 'duplicate_title'
            ? `同じ名前「${v.title}」のタブが、中身の入った状態ですでにあります（${s(j.url)}）。そのタブを直すか、講座名を変えて作り直すかを職員に聞く`
            : `要項のタブを作れませんでした（${s(j.reason)}${j.detail ? `：${s(j.detail).slice(0, 120)}` : ''}）` +
              (j.url ? `。作りかけのタブが残っています：${s(j.url)}（中身が空なら、同じ講座名でもう一度作るとそのタブに書きます）` : '');
    return { text: `${why}。職員にそのことを伝える。「作りました」とは書かない。`, made: '' };
  }
  return {
    text:
      `作った：${v.kind}のテンプレート「${s(j.docName)}」に、タブ「${v.title}」を足した（ステータス：下書き）。\n` +
      `リンク：${s(j.url)}\n` +
      '回答には、作ったタブのリンク（上の URL をそのまま）と、次にすること（中身を確かめて「未定」を埋める → 担当者がステータスを「確定」にすると経理へ連絡が行く）を書く。',
    made: `${v.kind}「${v.title}」`,
  };
}
