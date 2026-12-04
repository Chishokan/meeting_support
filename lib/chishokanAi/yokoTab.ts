// 智翔館AI：要項（有料講座・無料講座）を新しく作る（2026-12-04）。ほかに依存しない（テストしやすいように）。
//
// 要項は Google ドライブ「14_教務運営 > 04要項」の2つのテンプレートのドキュメント（有料講座／無料講座）に、
// 講座ごとのタブを足して書く運用（README「要項テンプレート」）。智翔館AI はそのタブを作る。
// 1. get_yoko_template：テンプレート（knowledge/40_要項/_TEMPLATE_有料講座.md・_TEMPLATE_無料講座.md）の本文と書くときの原則を AI に渡す
// 2. AI が会話で分かったことをテンプレートの形で埋め、職員に見せて確かめる（分からない項目は「未定」）
// 3. 職員が選択肢「この内容で要項のタブを作る」を選んだら create_yoko_tab で、テンプレートのドキュメントに講座名のタブを足して書く
//    （apps_script/Code.gs の createYokoTab_。ステータスは必ず「下書き」。確定は担当者がドキュメントで行う）
// 経理への連絡（要項連絡）は、担当者がドキュメントでステータスを「確定」にしたときに、これまでどおり YokoNotify.gs が行う。

export const YOKO_KINDS = ['有料講座', '無料講座'] as const;
export type YokoKind = (typeof YOKO_KINDS)[number];
export const YOKO_TEMPLATE_FILES: Record<YokoKind, string> = {
  有料講座: '40_要項/_TEMPLATE_有料講座.md',
  無料講座: '40_要項/_TEMPLATE_無料講座.md',
};
export const YOKO_MAX_CHARS = 20000;

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | '' => ((list as readonly string[]).includes(String(v)) ? (v as T) : '');

/** テンプレートのファイルから、front matter と冒頭の説明（<!-- -->）を除いた本文。 */
export function templateBody(raw: string): string {
  let s = String(raw ?? '').replace(/\r\n?/g, '\n');
  if (s.startsWith('---')) {
    const end = s.indexOf('\n---', 3);
    if (end >= 0) s = s.slice(end + 4);
  }
  return s.replace(/<!--[\s\S]*?-->/g, '').replace(/^\s+/, '').trimEnd();
}

/** テンプレートの冒頭の説明から「書くときの原則」の部分。 */
export function templateRules(raw: string): string {
  const m = /■\s*書くときの原則([\s\S]*?)(?:■\s*確定前のチェック|-->)/.exec(String(raw ?? ''));
  return m ? m[1].replace(/^\s*\n/, '').replace(/^ {2}/gm, '').trimEnd() : '';
}

const headKey = (s: string) => s.replace(/[\s　*]/g, '').replace(/（.*?）/g, '');

/** テンプレートの大きな節（## ＜…＞）の見出し。 */
export function templateSections(body: string): string[] {
  return body
    .split('\n')
    .map((l) => /^##\s+(＜[^＞]+＞)/.exec(l.trim())?.[1] ?? '')
    .filter(Boolean);
}

export const GET_YOKO_TEMPLATE_TOOL = {
  name: 'get_yoko_template',
  description:
    '要項（有料講座・無料講座）を新しく作るときに、まずテンプレートの本文と書くときの原則を読む。' +
    '有料講座＝受講料のある講習・講座。無料講座＝無料体験・説明会・セミナー・無料模試など。',
  input_schema: {
    type: 'object' as const,
    properties: { kind: { type: 'string', enum: YOKO_KINDS, description: '有料講座 か 無料講座' } },
    required: ['kind'],
  },
};

export const CREATE_YOKO_TAB_TOOL = {
  name: 'create_yoko_tab',
  description:
    '要項のテンプレートのドキュメント（04要項の有料講座／無料講座）に、講座名のタブを足して要項を書く。' +
    '先に get_yoko_template でテンプレートを読み、テンプレートの節（## ＜…＞）と並びをそのまま使って埋める。' +
    '職員に中身を見せ、選択肢「この内容で要項のタブを作る」が選ばれたときだけ呼ぶ。1回の回答で1つまで。' +
    'ステータスは「下書き」になる（確定は担当者がドキュメントで行う）。結果のリンクはそのまま書く。',
  input_schema: {
    type: 'object' as const,
    properties: {
      kind: { type: 'string', enum: YOKO_KINDS, description: '有料講座 か 無料講座' },
      course_name: { type: 'string', description: '講座名（タブの名前になる。例：冬期講習 中3）' },
      markdown: {
        type: 'string',
        description:
          'タブに書く要項の本文（Markdown）。1行目は「# 講座名 実施要項（年度）」。テンプレートの ## ＜…＞ の節をすべて残す。' +
          '分からない項目は空欄にせず「未定」。「←あてはまるものだけ残す」などの案内と「（例：…）」は消す。',
      },
    },
    required: ['kind', 'course_name', 'markdown'],
  },
};

export type YokoTabInput = { kind: YokoKind; title: string; markdown: string };

/** 作る前に確かめて整える。足りなければ AI に返す理由。 */
export function checkYokoTab(raw: Record<string, unknown>, template: string): { ok: true; value: YokoTabInput } | { ok: false; message: string } {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const kind = oneOf(YOKO_KINDS, o.kind);
  if (!kind) return { ok: false, message: 'kind は「有料講座」か「無料講座」にしてください。' };
  const title = String(o.course_name ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (title.length < 2) return { ok: false, message: 'course_name（講座名）を入れてください。タブの名前になります。' };
  if (/テンプレート/.test(title) || title.startsWith('_')) return { ok: false, message: '講座名に「テンプレート」や先頭の「_」は使えません（取り込みのときに飛ばされるため）。' };
  let md = String(o.markdown ?? '').replace(/\r\n?/g, '\n').trim();
  if (!md) return { ok: false, message: 'markdown（要項の本文）がありません。' };
  if (md.length > YOKO_MAX_CHARS) return { ok: false, message: `要項が長すぎます（${YOKO_MAX_CHARS.toLocaleString()}字まで）。` };

  const have = new Set(templateSections(md).map(headKey));
  const missing = templateSections(templateBody(template)).filter((h) => !have.has(headKey(h)));
  if (missing.length) return { ok: false, message: `テンプレートの節が足りません：${missing.join('・')}。get_yoko_template の本文の節（## ＜…＞）をすべて残して、分からないところは「未定」と書いてください。` };
  const leftovers = [
    /←\s*あてはまるもの/.test(md) ? '「←あてはまるものだけ残す」の案内' : '',
    /（例[：:]/.test(md) ? '「（例：…）」のひな形' : '',
    /◆?\s*記入例/.test(md) ? '記入例の節' : '',
  ].filter(Boolean);
  if (leftovers.length) return { ok: false, message: `テンプレートの書き方の案内が残っています：${leftovers.join('・')}。消してから作ってください。` };

  // 講座区分とステータスはこちらで決める（ステータスは必ず下書き）
  md = md.replace(/^(\s*[-*・]?\s*講座区分\s*[：:]).*$/m, `$1${kind}`);
  if (/^\s*[-*・]?\s*ステータス\s*[：:]/m.test(md)) md = md.replace(/^(\s*[-*・]?\s*ステータス\s*[：:]).*$/m, '$1下書き');
  else return { ok: false, message: '＜基本情報＞に「ステータス：」の行がありません（テンプレートのまま残してください。こちらで「下書き」にします）。' };
  if (!/^#\s+/.test(md)) md = `# ${title} 実施要項\n\n${md}`;
  return { ok: true, value: { kind, title, markdown: md } };
}

/** get_yoko_template の結果（AI に渡す文）。 */
export function templateToolResult(kind: YokoKind, raw: string): string {
  const rules = templateRules(raw);
  return [
    `【${kind}の要項テンプレート】`,
    rules ? `■ 書くときの原則\n${rules}` : '',
    '■ 作り方：下の本文の節（## ＜…＞）と並びをそのまま使い、会話で分かったことを埋める。分からない項目は空欄にせず「未定」。' +
      '「←あてはまるものだけ残す」は当てはまるものだけ残して案内を消す。「（例：…）」と記入例は消す。「経理記入欄」は空欄のまま。' +
      '作成者は依頼した職員の名前、作成日は今日。添付・議事録・過去の要項から取った項目は、どの資料から取ったかを回答で示す（過去の要項の年度違いの日付・金額は写さず「未定」）。埋めた本文を回答で見せ、選択肢「この内容で要項のタブを作る」で確かめてから create_yoko_tab を呼ぶ。',
    '■ テンプレートの本文',
    templateBody(raw),
  ]
    .filter(Boolean)
    .join('\n\n');
}
