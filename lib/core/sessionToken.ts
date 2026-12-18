import { createHmac, timingSafeEqual } from 'crypto';

// セッション Cookie の値を作る・読む（署名・期限・受け付けるかどうか）。Next の機能を使わないので node --test でも読める。
// 鍵（SESSION_SECRET か HUB_API_SECRET）を決めるのと、Cookie を読むのは auth.ts。

// ロール（給与アプリの users.role と同じ値）。
//   admin＝管理者 / staff＝社員（教室担当者） / employee＝社員（授業担当者） / teacher＝スタッフ
export type HubRole = 'admin' | 'staff' | 'employee' | 'teacher';

// name・campus は従来どおり（全アプリがこの2つで出し分けている）。
// campus は「いま使っている部門」。兼務の人はログイン時に選ぶ。
// uid 以降は共通ログイン（メール＋パスワード）で入った人だけが持つ。
export type Session = {
  name: string;
  campus: string;
  uid?: number;
  email?: string;
  role?: HubRole;
  depts?: string[];
  deptAdmin?: boolean;
  rooms?: string[];
  exp?: number; // 有効期限（UNIX秒）
};

// ------------------------------------------------------------
// 署名付きセッション（v1.0.0〜）
//   形式：v2.<内容のbase64url>.<HMAC-SHA256のbase64url>
//   鍵：SESSION_SECRET（無ければ HUB_API_SECRET）。32文字以上。
//   鍵が無いあいだは、従来の署名なしの形で作る（本番を壊さないため）。
//
// 名前ログイン（部門とお名前を選ぶ）は v1.59.0 で廃止した（統合計画 第7段階）。
//   鍵のある環境（本番・dev）で受け付けるのは、共通ログイン（メール＋パスワード）か給与アプリからの引き継ぎで作った、
//   署名付き（v2.）で uid のあるセッションだけ。名前ログインで作られた Cookie（署名付きでも uid が無い）は、その場で無効になる。
//   鍵が無い手元の環境だけは、署名なしの Cookie（名前と部門）を受け付ける（マニュアルの写真撮りなど。共通ログインは鍵が無いと動かない）。
// ------------------------------------------------------------

/** 共通ログインのユーザー ID（給与アプリの users.id）があるか。 */
function hasUid(uid: unknown): boolean {
  if (typeof uid === 'number') return Number.isInteger(uid) && uid > 0;
  return typeof uid === 'string' && /^[1-9]\d*$/.test(uid);
}

function b64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function sign(payload: string, key: string): string {
  return b64url(createHmac('sha256', key).update(payload).digest());
}

/** セッションを Cookie の値にする。key が空なら署名なし（手元の環境だけ）。 */
export function encodeSessionToken(s: Session, key: string, maxAgeSec: number): string {
  if (!key) return Buffer.from(JSON.stringify(s), 'utf8').toString('base64');
  const body: Session = { ...s, exp: Math.floor(Date.now() / 1000) + maxAgeSec };
  const payload = b64url(Buffer.from(JSON.stringify(body), 'utf8'));
  return `v2.${payload}.${sign(payload, key)}`;
}

/** Cookie の値をセッションに戻す。受け付けないものは null。key は署名の鍵（空＝鍵の無い手元の環境）。 */
export function decodeSessionToken(raw: string | undefined | null, key: string): Session | null {
  if (!raw) return null;
  try {
    if (raw.startsWith('v2.')) {
      const [, payload, sig] = raw.split('.');
      if (!key || !payload || !sig) return null;
      const want = Buffer.from(sign(payload, key));
      const got = Buffer.from(sig);
      if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
      const s = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) as Session;
      if (!s.exp || s.exp < Date.now() / 1000) return null;
      // 共通ログインの人だけ（uid が無いのは名前ログインで作られたもの）。給与アプリは数で返すが、念のため数字の文字も受け付ける
      if (!hasUid(s.uid)) return null;
      return s.name && typeof s.campus === 'string' ? s : null;
    }
    // 署名なしは、鍵の無い手元の環境だけ
    if (key) return null;
    const s = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as Session;
    if (!s || typeof s.name !== 'string' || typeof s.campus !== 'string') return null;
    // 署名なしの Cookie は書き換えられるので、共通ログインの情報は信用しない
    return { name: s.name, campus: s.campus };
  } catch {
    return null;
  }
}
