// 応募画面（LIFF）から来た人の LINE アカウントを確かめる。サーバ専用。
//
// 画面は LINE の中で開き（LIFF）、LINE ログインの ID トークンを送ってくる。ここで LINE に問い合わせて
// （https://api.line.me/oauth2/v2.1/verify）、トークンが本物で、うちの LINE ログインチャネル宛てかを確かめ、
// LINE の userId（sub）と表示名を取り出す。画面から来た userId や名前は信じない。
//
//   SUKIMA_LIFF_ID          … LIFF アプリの ID（例 2012xxxxxx-AbCdEfGh）。応募画面に渡す
//   SUKIMA_LINE_CHANNEL_ID  … LIFF を作った LINE ログインチャネルのチャネル ID（数字）。ID トークンの宛先の確認に使う
// どちらも秘密の値ではない（チャネルシークレットは使わない）。
//
// 手元の開発（NODE_ENV が production でない、かつ SUKIMA_LINE_CHANNEL_ID が無い）だけは、
// 「dev:<id>」のトークンを試しの LINE アカウントとして通す。Vercel（本番・dev・プレビュー）では通らない。

export type LineUser = { userId: string; name: string };

export function liffId(): string {
  return (process.env.SUKIMA_LIFF_ID ?? '').trim();
}

function channelId(): string {
  return (process.env.SUKIMA_LINE_CHANNEL_ID ?? '').trim();
}

/** 手元の開発で、LINE なしで画面を試せるか。 */
export function devLineMode(): boolean {
  return process.env.NODE_ENV !== 'production' && !channelId();
}

export async function verifyLineIdToken(idToken: string): Promise<LineUser | null> {
  const token = (idToken ?? '').trim();
  if (!token) return null;
  if (devLineMode()) {
    const m = /^dev:([A-Za-z0-9_-]{4,40})$/.exec(token);
    return m ? { userId: `Udev${m[1]}`, name: 'テスト（手元）' } : null;
  }
  const cid = channelId();
  if (!cid) return null;
  try {
    const res = await fetch('https://api.line.me/oauth2/v2.1/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ id_token: token, client_id: cid }),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const j = (await res.json().catch(() => null)) as { sub?: string; name?: string; aud?: string } | null;
    if (!j?.sub || (j.aud && j.aud !== cid)) return null;
    return { userId: j.sub, name: (j.name ?? '').slice(0, 60) };
  } catch {
    return null;
  }
}

/** API の本文から ID トークンを取り出して確かめる（Authorization: Bearer でも本文の idToken でもよい）。 */
export async function lineUserFrom(req: Request, body?: Record<string, unknown>): Promise<LineUser | null> {
  const h = req.headers.get('authorization') ?? '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : String(body?.idToken ?? '');
  return verifyLineIdToken(t);
}
