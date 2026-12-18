'use client';

import { useEffect, useState } from 'react';

// ログイン画面（メールアドレス＋パスワード）。名前ログイン（部門とお名前を選ぶ）は v1.59.0 で廃止した。

// ログイン後の行き先。既定は総合画面（/）。外部 URL へ飛ばされないよう、"/" で始まる相対パスだけを受け付ける。
function nextPath(): string {
  try {
    const n = new URLSearchParams(window.location.search).get('next') || '';
    if (n.startsWith('/') && !n.startsWith('//')) return n;
  } catch {}
  return '/';
}

const NOTICES: Record<string, string> = {
  relogin: '給与アプリへ移るには、メールアドレスとパスワードでログインし直してください。',
  handoff: 'ログインを引き継げませんでした（リンクの有効期限は1分です）。ここからログインしてください。',
  nodept: '所属部門が登録されていません。管理者にお問い合わせください。',
  // 給与アプリから移ってきた人のロールが、智翔館アプリに入れないとき（lib/core/hub.ts の HUB_LOGIN_ROLES）
  staff: 'このアカウントでは智翔館アプリを利用できません。管理者にお問い合わせください。',
};

export default function LoginForm({ hubReady, forgotUrl }: { hubReady: boolean; forgotUrl: string }) {
  const [notice, setNotice] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // 共通ログイン
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [depts, setDepts] = useState<string[]>([]);
  const [dept, setDept] = useState('');

  useEffect(() => {
    const n = new URLSearchParams(window.location.search).get('notice') || '';
    setNotice(NOTICES[n] || '');
  }, []);

  async function post(url: string, body: unknown) {
    setBusy(true);
    setErr('');
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(d.error || 'ログインに失敗しました。');
        setBusy(false);
        return;
      }
      if (d.needCampus) {
        setDepts(d.departments || []);
        setDept((d.departments || [])[0] || '');
        setBusy(false);
        return;
      }
      window.location.href = nextPath();
    } catch {
      setErr('通信エラーが発生しました。');
      setBusy(false);
    }
  }

  function submitHub(e: React.FormEvent) {
    e.preventDefault();
    post('/api/auth/login', { email, password, campus: depts.length ? dept : undefined });
  }

  // 共通ログインの設定（HUB_API_URL・HUB_API_SECRET）が無い環境では入れない（手元で動かすときなど）
  if (!hubReady) {
    return (
      <div className="wrap">
        <div className="card">
          <h1>智翔館アプリ</h1>
          <p className="sub">この環境ではログインの設定ができていません。管理者にお問い合わせください。</p>
        </div>
      </div>
    );
  }

  return (
    <div className="wrap">
      <form className="card" onSubmit={submitHub}>
        <h1>智翔館アプリ</h1>
        <p className="sub">メールアドレスとパスワードでログインします</p>
        {notice && <div className="err">{notice}</div>}

        {depts.length === 0 ? (
          <>
            <label>メールアドレス</label>
            <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <label>パスワード</label>
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </>
        ) : (
          <>
            <label>どの部門で使いますか（兼務の方）</label>
            <select value={dept} onChange={(e) => setDept(e.target.value)}>
              {depts.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </>
        )}

        <button className="primary" disabled={busy}>
          {busy ? '確認中…' : depts.length ? 'この部門ではじめる' : 'ログイン'}
        </button>
        {err && <div className="err">{err}</div>}
        <p className="sub" style={{ marginTop: 12 }}>
          {forgotUrl ? <a href={forgotUrl}>パスワードを忘れた方・まだ決めていない方</a> : 'パスワードがわからないときは、管理者にお問い合わせください。'}
        </p>
        <p className="sub">
          「部門とお名前を選ぶ」入り方は終了しました。パスワードをまだ決めていない方は、上のリンクから決めてください。
        </p>
      </form>
    </div>
  );
}
