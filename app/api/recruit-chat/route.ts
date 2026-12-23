// 採用チャット（採用サイト・職種別の募集ページの「AIに質問」）の受け口。ログインなしで、採用サイトから呼ばれる。
//   POST … 本文は JSON 文字列 { messages: [{ role, content }], page }（Content-Type は text/plain でよい＝事前確認なしで送れる）
//          → AIの答えを文字のまま流して返す（text/plain のストリーム）。断るときは 4xx/5xx と、画面にそのまま出せる文
//   OPTIONS … CORS の事前確認
// 答えの元は lib/recruitChat/answerSource.md、答え方の決まりは lib/recruitChat/prompt.ts、入口の決まりは lib/recruitChat/guard.ts。
// キャラクター「ショウ」が育つしくみ（答えた数で姿が変わる・人事が教えた答えを使う）は lib/recruitChat/growth.ts と store.ts。
//   答える前の「これまでに答えた数」をヘッダ X-Sho-Answered で返す（窓が、この質問で姿が変わったかを知るため）。
import Anthropic from '@anthropic-ai/sdk';
import answerSource from '@/lib/recruitChat/answerSource.md';
import { buildRecruitChatSystem, pageNote, REFUSALS } from '@/lib/recruitChat/prompt';
import {
  PAGES,
  clientIp,
  createRateLimiter,
  isAllowedOrigin,
  jstDay,
  normalizeMessages,
  pageKeyOf,
  parseOrigins,
} from '@/lib/recruitChat/guard';
import { logInteraction } from '@/lib/core/log';
import { growthNote, growthOf, isUnknownAnswer, lessonsText } from '@/lib/recruitChat/growth';
import { countAnswered, recordAnswer, taughtLessons } from '@/lib/recruitChat/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const client = new Anthropic();

// 既定は Claude Opus 5.5。費用を下げたいときは Vercel の環境変数 RECRUIT_CHAT_MODEL で変えられる（例：claude-haiku-5-5）。
const MODEL = process.env.RECRUIT_CHAT_MODEL || 'claude-opus-5-5';
// 答えを断られたとき（安全のための判定）に別のモデルで答え直す仕組み。使えるモデルだけで付ける。
const USE_FALLBACK = /^claude-(opus-5|sonnet-5-5|fable-5)/.test(MODEL);

// 回数の上限（サーバ1台ごとの目安）。同じ人は10分に15回まで、1台あたり1日 RECRUIT_CHAT_DAILY_MAX 回まで。
const perVisitor = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 15 });
const DAILY_MAX = Number(process.env.RECRUIT_CHAT_DAILY_MAX) || 500;
const daily = { day: '', count: 0 };

const SYSTEM_TEXT = buildRecruitChatSystem(answerSource);

function corsHeaders(origin: string | null): Record<string, string> {
  const h: Record<string, string> = { Vary: 'Origin' };
  if (origin) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
    h['Access-Control-Max-Age'] = '86400';
    h['Access-Control-Expose-Headers'] = 'X-Sho-Answered';
  }
  return h;
}

function plain(text: string, status: number, headers: Record<string, string>): Response {
  return new Response(text, {
    status,
    headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function checkOrigin(req: Request): { ok: boolean; origin: string | null } {
  const origin = req.headers.get('origin');
  const self = new URL(req.url).origin;
  return { ok: isAllowedOrigin(origin, parseOrigins(process.env.RECRUIT_CHAT_ORIGINS), self), origin };
}

export async function OPTIONS(req: Request) {
  const { ok, origin } = checkOrigin(req);
  return new Response(null, { status: ok ? 204 : 403, headers: corsHeaders(ok ? origin : null) });
}

export async function POST(req: Request) {
  const { ok: originOk, origin } = checkOrigin(req);
  if (!originOk) return plain('forbidden', 403, corsHeaders(null));
  const cors = corsHeaders(origin);

  if (process.env.RECRUIT_CHAT_OFF === '1') return plain(REFUSALS.off, 503, cors);

  let body: { messages?: unknown; page?: unknown } = {};
  try {
    body = JSON.parse(await req.text());
  } catch {
    return plain(REFUSALS.error, 400, cors);
  }
  const norm = normalizeMessages(body.messages);
  if (!norm.ok) {
    if (norm.reason === 'too_long') return plain(REFUSALS.too_long, 400, cors);
    if (norm.reason === 'too_many_turns') return plain(REFUSALS.too_many_turns, 400, cors);
    return plain(REFUSALS.error, 400, cors);
  }
  const page = pageKeyOf(body.page);

  const now = Date.now();
  const ip = clientIp(req.headers.get('x-forwarded-for'), req.headers.get('x-real-ip'));
  const rl = perVisitor.hit(ip, now);
  if (!rl.ok) return plain(REFUSALS.rate_limited, 429, { ...cors, 'Retry-After': String(rl.retryAfterSec) });
  const day = jstDay(now);
  if (daily.day !== day) {
    daily.day = day;
    daily.count = 0;
  }
  if (daily.count >= DAILY_MAX) return plain(REFUSALS.busy, 429, cors);
  daily.count += 1;

  // これまでに答えた数（姿）と、人事が教えた答え。読めなくても答えは止めない（ひよこのまま・教えた答えなし）。
  const [answered, lessons] = await Promise.all([countAnswered(), taughtLessons()]);
  const taught = lessonsText(lessons);

  // 回答資料と決まりは毎回同じなので、キャッシュする（2回目からの読み込みが安くなる）。
  // 人事が教えた答えは、教えたときだけ変わるので、その後ろでキャッシュする。ページの一言といまの姿は毎回変わるので、いちばん後ろ。
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: 'text', text: SYSTEM_TEXT, cache_control: { type: 'ephemeral' } },
    ...(taught ? [{ type: 'text' as const, text: taught, cache_control: { type: 'ephemeral' as const } }] : []),
    {
      type: 'text',
      text: pageNote(page === 'site' ? null : PAGES[page]) + (answered === null ? '' : '\n' + growthNote(growthOf(answered))),
    },
  ];
  const messages: Anthropic.Beta.BetaMessageParam[] = norm.messages.map((m) => ({ role: m.role, content: m.content }));

  // effort（考える深さ）と fallbacks は、このリポジトリの SDK（0.69）の型にまだ無いので、型の外から渡す。
  // SDK は知らない項目もそのまま API に送る。流れてくる知らない種類のイベントは読み飛ばす。
  const params = {
    model: MODEL,
    max_tokens: 2000,
    system,
    messages,
    stream: true,
    output_config: { effort: 'low' },
    ...(USE_FALLBACK ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
  } as unknown as Anthropic.Beta.Messages.MessageCreateParamsStreaming;

  const encoder = new TextEncoder();
  let full = '';
  let usageLog = '';
  let failed = false; // 断った・うまく答えられなかった（数えない）
  const lastUser = norm.messages[norm.messages.length - 1].content;

  const rs = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (t: string) => {
        full += t;
        controller.enqueue(encoder.encode(t));
      };
      try {
        const stream = await client.beta.messages.create(params);
        for await (const ev of stream) {
          if (ev.type === 'message_start') {
            const u = ev.message.usage;
            usageLog = `in=${u.input_tokens} cache_read=${u.cache_read_input_tokens ?? 0} cache_write=${u.cache_creation_input_tokens ?? 0}`;
          } else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
            send(ev.delta.text);
          } else if (ev.type === 'message_delta') {
            usageLog += ` out=${ev.usage.output_tokens}`;
            if ((ev.delta.stop_reason as string | null) === 'refusal') {
              failed = true;
              send((full ? '\n\n' : '') + REFUSALS.refusal);
            }
          }
        }
        if (!full) {
          failed = true;
          send(REFUSALS.error);
        }
      } catch (e) {
        failed = true;
        send((full ? '\n\n' : '') + (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError ? REFUSALS.busy : REFUSALS.error));
        try {
          console.error('[RECRUIT_CHAT] error', e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : String(e));
        } catch {}
      } finally {
        try {
          console.log('[RECRUIT_CHAT]', `page=${page}`, `model=${MODEL}`, usageLog);
        } catch {}
        // どんな質問が来ているかを、会話ログ（スプレッドシート）に残す。答えの改善と、よくある質問の見直しに使う。
        // 答えられた質問は数え（ショウが育つ）、資料に無くて答えられなかった質問は、人事が教える質問として残す。
        const unknown = !failed && isUnknownAnswer(full);
        await Promise.all([
          logInteraction(
            { user: '採用サイトの訪問者', campus: '採用チャット', input: `[採用チャット:${page}] ${lastUser}`, output: full },
            { timeoutMs: 3000 },
          ).catch(() => {}),
          failed ? Promise.resolve() : recordAnswer({ page, unknown, question: lastUser, aiAnswer: full }).catch(() => {}),
        ]);
        controller.close();
      }
    },
  });

  return new Response(rs, {
    headers: {
      ...cors,
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      ...(answered === null ? {} : { 'X-Sho-Answered': String(answered) }),
    },
  });
}
