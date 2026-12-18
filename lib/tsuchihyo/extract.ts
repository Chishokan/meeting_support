// 通知表の画像から9教科の評定を読む（Claude）。サーバ専用。
// ★AI に送るのは「評定の表」を切り抜いた画像だけ（氏名の欄は画面側で外してある）。氏名は読ませない・返させない。
// ★画像も読み取り結果もログに書かない（失敗したときの理由だけを書く）。ファイル保管（Files API）・キャッシュは使わない。

import Anthropic from '@anthropic-ai/sdk';
import { MODEL, THINKING } from '@/lib/systemPrompt';
import { fromAiInput, type Extracted } from './model';

// 通知表の読み取りだけ別のモデルにしたいときは TSUCHIHYO_MODEL（無ければ全機能共通の MODEL）。
const TSU_MODEL = process.env.TSUCHIHYO_MODEL || MODEL;

const client = new Anthropic();

const PROMPT = `日本の中学校の通知表（通信簿）の、評定の表の画像です。各教科の「評定」（5段階の 1〜5）を読み取り、record_ratings で記録してください。

ルール:
- 「観点別評価」（A・B・C など）と「評定」が別々にあるときは、「評定」の数字だけを読む。
- 学期ごとの列があるときは、いちばん新しい学期（評定が入っている、いちばん右か下の列）を読む。
- 外国語・外国語（英語）は英語、保健体育は保体として記録する。
- 技術・家庭が1つの評定なら gika に入れる。技術分野と家庭分野で別々の評定なら gijutsu と katei に入れ、gika は null にする。
- 表に無い教科、読めない教科、1〜5 以外の表記は null にする（推測で埋めない）。
- 画像に人の名前が写っていても、読み取らない。`;

const TOOL: Anthropic.Tool = {
  name: 'record_ratings',
  description: '通知表から読んだ評定を記録する。',
  input_schema: {
    type: 'object',
    properties: Object.fromEntries(
      ['kokugo', 'eigo', 'sugaku', 'shakai', 'rika', 'ongaku', 'bijutsu', 'hotai', 'gika', 'gijutsu', 'katei']
        .map((k) => [k, { type: ['integer', 'null'], minimum: 1, maximum: 5 }]),
    ),
    required: ['kokugo', 'eigo', 'sugaku', 'shakai', 'rika', 'ongaku', 'bijutsu', 'hotai', 'gika'],
  },
};

export type ExtractResult = ({ ok: true } & Extracted) | { ok: false; reason: string };

export async function extractRatings(base64: string): Promise<ExtractResult> {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, reason: 'ai_not_configured' };
  try {
    const res = await client.messages.create({
      model: TSU_MODEL,
      max_tokens: 600,
      thinking: THINKING,
      tools: [TOOL],
      tool_choice: { type: 'tool', name: TOOL.name },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: base64 } },
          { type: 'text', text: PROMPT },
        ],
      }],
    });
    if (res.stop_reason === 'refusal') return { ok: false, reason: 'ai_refused' };
    const use = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    if (!use) return { ok: false, reason: 'ai_no_result' };
    return { ok: true, ...fromAiInput(use.input) };
  } catch (err) {
    try { console.log('[tsuchihyo] extract failed', err instanceof Anthropic.APIError ? `${err.status}` : 'error'); } catch {}
    const status = err instanceof Anthropic.APIError ? err.status : 0;
    return { ok: false, reason: status === 429 || status === 529 ? 'ai_busy' : 'ai_failed' };
  }
}
