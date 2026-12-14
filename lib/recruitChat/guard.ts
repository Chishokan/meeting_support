// 採用チャット（採用サイトの「AIに質問」）の入口で使う決まり。ログインなしで外から呼ばれるので、ここで絞る。
//   ・会話の形を整える（役割・長さ・往復の数）
//   ・どのサイトから呼んでよいか（Origin）
//   ・回数の上限（同じ人が短い時間に送りすぎない）
// どれも純粋な関数にして、npm test で確かめる（lib/recruitChat/guard.test.ts）。

export type ChatMsg = { role: 'user' | 'assistant'; content: string };

/** 1回の質問の文字数の上限。長い文はここで止める（AIに渡す量と費用を抑える）。 */
export const MAX_USER_CHARS = 400;
/** AIの答えとして戻ってくる文の上限（画面から送り返されるので、改ざんされても長くならないように）。 */
export const MAX_ASSISTANT_CHARS = 2000;
/** 1つの会話で受け付ける質問の数。超えたら採用LINEへ案内する。 */
export const MAX_USER_TURNS = 10;

export type NormalizeResult =
  | { ok: true; messages: ChatMsg[] }
  | { ok: false; reason: 'empty' | 'too_long' | 'too_many_turns' | 'bad_order' };

/**
 * 画面から届いた会話を整える。
 * - role は user / assistant だけ。中身は文字列だけ（それ以外は捨てる）
 * - 空の発言は捨て、user と assistant が交互になっていなければ断る
 * - 最後は user の質問。質問は MAX_USER_CHARS 字まで、質問の数は MAX_USER_TURNS まで
 * - assistant の文は MAX_ASSISTANT_CHARS で切る
 */
export function normalizeMessages(raw: unknown): NormalizeResult {
  if (!Array.isArray(raw)) return { ok: false, reason: 'empty' };
  const msgs: ChatMsg[] = [];
  for (const m of raw) {
    if (!m || typeof m !== 'object') continue;
    const role = (m as { role?: unknown }).role;
    const content = (m as { content?: unknown }).content;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') continue;
    const text = content.replace(/\r\n?/g, '\n').trim();
    if (!text) continue;
    msgs.push({ role, content: role === 'assistant' ? text.slice(0, MAX_ASSISTANT_CHARS) : text });
  }
  if (msgs.length === 0) return { ok: false, reason: 'empty' };
  for (let i = 0; i < msgs.length; i++) {
    const want = i % 2 === 0 ? 'user' : 'assistant';
    if (msgs[i].role !== want) return { ok: false, reason: 'bad_order' };
  }
  const last = msgs[msgs.length - 1];
  if (last.role !== 'user') return { ok: false, reason: 'bad_order' };
  if (last.content.length > MAX_USER_CHARS) return { ok: false, reason: 'too_long' };
  const turns = msgs.filter((m) => m.role === 'user').length;
  if (turns > MAX_USER_TURNS) return { ok: false, reason: 'too_many_turns' };
  return { ok: true, messages: msgs };
}

/** 画面の場所（どの募集ページから聞いているか）。決まった値だけを受け付け、それ以外は「採用サイト」とする。 */
export const PAGES = {
  toshin: '東進スタッフ（東進衛星予備校）の募集ページ',
  teacher: '学生講師（塾の先生）の募集ページ',
  'red-hiu': '自立学習RED 日宇教室 オープニングスタッフの募集ページ',
  parttime: 'アルバイト募集の一覧ページ',
  mid: '正社員（経験者採用）のページ',
  new: '新卒採用のページ',
  site: '採用サイト',
} as const;
export type PageKey = keyof typeof PAGES;

export function pageKeyOf(v: unknown): PageKey {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(PAGES, v) ? (v as PageKey) : 'site';
}

/** 既定で呼んでよいサイト（採用サイト）。RECRUIT_CHAT_ORIGINS（カンマ区切り）で置き換えられる。 */
export const DEFAULT_ORIGINS = ['https://chishokan.co.jp', 'https://www.chishokan.co.jp'];

export function parseOrigins(env: string | undefined): string[] {
  const list = (env ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return list.length ? list : DEFAULT_ORIGINS;
}

/**
 * 呼んでよい Origin か。採用サイト（allow）と、このアプリ自身（お試しページ）だけ。
 * Origin が無いリクエスト（ブラウザ以外）は断る。
 */
export function isAllowedOrigin(origin: string | null, allow: string[], self: string): boolean {
  if (!origin) return false;
  const o = origin.replace(/\/+$/, '');
  return o === self || allow.includes(o);
}

/**
 * 回数の上限（固定の時間枠）。サーバの1台ごとに数える簡易版なので、目安として使う。
 * 本当の上限（費用の上限）は Anthropic の管理画面の利用上限で決める。
 */
export function createRateLimiter(opts: { windowMs: number; max: number; maxKeys?: number }) {
  const hits = new Map<string, { start: number; count: number }>();
  const maxKeys = opts.maxKeys ?? 5000;
  return {
    /** 1回分を数える。ok: false なら retryAfterSec 秒後にまた送れる。 */
    hit(key: string, now: number): { ok: boolean; retryAfterSec: number } {
      const cur = hits.get(key);
      if (!cur || now - cur.start >= opts.windowMs) {
        if (hits.size >= maxKeys) {
          // 古い枠を捨てる（メモリを使いすぎないように）
          for (const [k, v] of hits) if (now - v.start >= opts.windowMs) hits.delete(k);
          if (hits.size >= maxKeys) hits.clear();
        }
        hits.set(key, { start: now, count: 1 });
        return { ok: true, retryAfterSec: 0 };
      }
      if (cur.count >= opts.max) {
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((cur.start + opts.windowMs - now) / 1000)) };
      }
      cur.count += 1;
      return { ok: true, retryAfterSec: 0 };
    },
  };
}

/** 日本時間の日付（YYYY-MM-DD）。1日あたりの上限を数える区切りに使う。 */
export function jstDay(now: number): string {
  return new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** x-forwarded-for の先頭（訪問者の IP）。無ければ 'unknown'。 */
export function clientIp(forwardedFor: string | null, realIp: string | null): string {
  const first = (forwardedFor ?? '').split(',')[0]?.trim();
  return first || realIp?.trim() || 'unknown';
}
