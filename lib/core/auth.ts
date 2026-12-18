import { cookies } from 'next/headers';
import { SESSION_COOKIE, SESSION_MAX_AGE } from './sessionCookie';
import { decodeSessionToken, encodeSessionToken, type Session } from './sessionToken';

export { SESSION_COOKIE, SESSION_MAX_AGE };

export type { HubRole, Session } from './sessionToken';

// 署名の鍵：SESSION_SECRET（無ければ HUB_API_SECRET）。32文字以上。無ければ空（手元の環境）。
function secret(): string {
  const s = process.env.SESSION_SECRET || process.env.HUB_API_SECRET || '';
  return s.length >= 32 ? s : '';
}

export function encodeSession(s: Session): string {
  return encodeSessionToken(s, secret(), SESSION_MAX_AGE);
}

/** Cookie の値をセッションに戻す。受け付ける・受け付けないの決まりは sessionToken.ts（名前ログインは v1.59.0 で廃止）。 */
export function decodeSession(raw: string | undefined | null): Session | null {
  return decodeSessionToken(raw, secret());
}

export function getSession(): Session | null {
  return decodeSession(cookies().get(SESSION_COOKIE)?.value);
}

// レスポンスに付ける Cookie の設定（ログイン・引き継ぎで共通）
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: SESSION_MAX_AGE,
};

/**
 * ログインで本人を確かめたメールアドレス（小文字）。確かめていなければ null。
 *
 * 共通ログイン（メール＋パスワード）で入り、署名を確かめたセッションだけが email を持つ（decodeSession）。
 * 鍵の無い手元の環境（署名なしの Cookie）では null。
 * これが null の間は、本人だけが見られることを前提にした機能（智翔館AIの会話の保存・いつものコンテキスト）は使えない。
 */
export function verifiedEmail(): string | null {
  const e = getSession()?.email?.trim().toLowerCase() ?? '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}
