'use client';

// 総合画面（メニュー）上部の「新着のお知らせ」。決まりは lib/portalNews.ts、集めるのは app/api/news。社員だけに出す。
// 枠には3〜4行だけ見せ、ほかは枠の中をスクロールして見る（app/globals.css の「新着のお知らせ」）。
// 押すと、議事録・事前共有はダッシュボードでその詳細が開き、数値報告・門配はその入力画面が開き、動画は YouTube が新しいタブで開く。
// 管理部門には［＋ 動画を載せる］を出す（全体会議のダイジェストなど。app/api/news/videos）。

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { SkLines } from '@/components/Skeleton';
import { dbErrorText } from '@/lib/core/dbError';
import { NEWS_DAYS, VIDEO_NEWS_DAYS, isNewItem, jstToday, newsDate, type NewsItem, type NewsKind } from '@/lib/portalNews';

const TAG: Record<NewsKind, string> = {
  minutes: '議事録',
  preshare: '事前共有',
  numbers: '数値報告',
  monpai: '門配',
  video: '動画',
};
const FAILED: Record<string, string> = {
  minutes: '議事録',
  preshare: '事前共有',
  numbers: '数値報告の期限',
  monpai: '門配',
};

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; items: NewsItem[]; today: string; failed: string[]; canPostVideo: boolean };

// 動画の入力欄のタイトルの下書き（例：12月 全体会議 ダイジェスト）
function defaultTitle(today: string): string {
  return `${Number(today.slice(5, 7))}月 全体会議 ダイジェスト`;
}

export default function PortalNews() {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/news', { cache: 'no-store' });
      const j = await res.json().catch(() => null);
      if (j?.ok && Array.isArray(j.items)) {
        setState({
          status: 'ok',
          items: j.items as NewsItem[],
          today: typeof j.today === 'string' ? j.today : jstToday(),
          failed: Array.isArray(j.failed) ? (j.failed as string[]) : [],
          canPostVideo: j.canPostVideo === true,
        });
      } else {
        setState({ status: 'error', message: 'お知らせを読み込めませんでした。' });
      }
    } catch {
      setState({ status: 'error', message: 'お知らせを読み込めませんでした。' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const ok = state.status === 'ok' ? state : null;
  const count = ok ? ok.items.length : 0;
  const videos = ok ? ok.items.filter((it) => it.kind === 'video') : [];

  function failText(j: { error?: string; reason?: string; code?: string; message?: string } | null): string {
    if (j?.error) return j.error;
    if (j?.reason === 'db_error') return dbErrorText(j.code ?? '', j.message ?? '');
    if (j?.reason === 'not_configured') return 'データベース（Supabase）が未設定のため、動画を載せられません。';
    return '保存できませんでした。時間をおいてもう一度お試しください。';
  }

  async function post(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/news/videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, url }),
      });
      const j = await res.json().catch(() => null);
      if (j?.ok) {
        setMsg({ ok: true, text: `「${title.trim()}」をお知らせに載せました。` });
        setUrl('');
        await load();
      } else {
        setMsg({ ok: false, text: failText(j) });
      }
    } catch {
      setMsg({ ok: false, text: failText(null) });
    } finally {
      setBusy(false);
    }
  }

  async function remove(it: NewsItem) {
    const name = it.text.replace(/の動画を公開しました$/, '');
    if (!confirm(`${name}をお知らせから取り下げますか？（YouTube の動画そのものは消えません）`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const id = it.key.replace(/^video-/, '');
      const res = await fetch(`/api/news/videos?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      const j = await res.json().catch(() => null);
      if (j?.ok) {
        setMsg({ ok: true, text: `${name}を取り下げました。` });
        await load();
      } else {
        setMsg({ ok: false, text: failText(j) });
      }
    } catch {
      setMsg({ ok: false, text: failText(null) });
    } finally {
      setBusy(false);
    }
  }

  function openForm() {
    if (!formOpen && ok && !title) setTitle(defaultTitle(ok.today));
    setMsg(null);
    setFormOpen((v) => !v);
  }

  return (
    <section className="portal-news" aria-labelledby="portal-news-title">
      <div className="portal-news-head">
        <h2 id="portal-news-title">新着のお知らせ</h2>
        {count > 0 && <span className="portal-news-count">{count}件</span>}
        {count > 4 && <span className="portal-news-hint">枠の中をスクロールすると続きが見られます</span>}
        {ok?.canPostVideo && (
          <button type="button" className="portal-news-add" onClick={openForm} aria-expanded={formOpen}>
            {formOpen ? '閉じる' : '＋ 動画を載せる'}
          </button>
        )}
      </div>

      {formOpen && ok?.canPostVideo && (
        <form className="portal-news-form" onSubmit={post}>
          <p className="portal-news-form-lead">
            全体会議のダイジェストなど、智翔館の公式 YouTube の動画をお知らせに載せます（社員だけに、載せてから{VIDEO_NEWS_DAYS}日間出ます）。限定公開の動画も載せられます。
          </p>
          <label>
            <span>タイトル</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="12月 全体会議 ダイジェスト" required />
          </label>
          <label>
            <span>YouTube のURL</span>
            <input
              type="url"
              inputMode="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://youtu.be/…"
              required
            />
          </label>
          <div className="portal-news-form-actions">
            <button type="submit" className="portal-news-submit" disabled={busy}>{busy ? '保存中…' : '載せる'}</button>
          </div>
          {msg && <p className={`portal-news-msg${msg.ok ? ' ok' : ''}`} role="status">{msg.text}</p>}
          {videos.length > 0 && (
            <div className="portal-news-videos">
              <span>載せている動画</span>
              <ul>
                {videos.map((v) => (
                  <li key={v.key}>
                    <span className="news-date">{newsDate(v.at)}</span>
                    <a href={v.href} target="_blank" rel="noopener noreferrer">{v.text.replace(/の動画を公開しました$/, '')}</a>
                    <button type="button" onClick={() => remove(v)} disabled={busy}>取り下げる</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </form>
      )}

      {state.status === 'loading' && (
        <div className="portal-news-empty">
          <SkLines lines={3} label="お知らせを読み込み中" />
        </div>
      )}
      {state.status === 'error' && <p className="portal-news-empty">{state.message}</p>}
      {ok && (
        <>
          {ok.items.length === 0 ? (
            // 読み込めなかったものがあるときは「新着はありません」と言い切らない（下の一言だけ出す）
            ok.failed.length === 0 && <p className="portal-news-empty">この{NEWS_DAYS}日間の新着はありません。</p>
          ) : (
            // 枠の中だけスクロールする。キーボードでもスクロールできるよう tabIndex を付ける。
            <ul className="portal-news-list" tabIndex={0} aria-label="新着のお知らせの一覧">
              {ok.items.map((it) => {
                const isNew = isNewItem(it, ok.today);
                const full = [it.campus, it.text, it.note, it.by && `（${it.by}）`].filter(Boolean).join(' ');
                const cls = `portal-news-item k-${it.kind}${it.urgent ? ' urgent' : ''}`;
                const body = (
                  <>
                    <span className="news-date">{it.urgent ? it.flag ?? '期限' : newsDate(it.at)}</span>
                    <span className={`news-tag k-${it.kind}`}>{TAG[it.kind] ?? it.kind}</span>
                    <span className="news-body">
                      {it.campus && <b className="news-campus">{it.campus}</b>}
                      <span className="news-text">{it.text}</span>
                      {it.note && <span className="news-note">{it.note}</span>}
                      {it.by && <span className="news-by">（{it.by}）</span>}
                    </span>
                    {isNew && <span className="news-new">NEW</span>}
                  </>
                );
                return (
                  <li key={it.key}>
                    {it.external ? (
                      <a href={it.href} className={cls} title={`${full}（YouTube が新しいタブで開きます）`} target="_blank" rel="noopener noreferrer">
                        {body}
                      </a>
                    ) : (
                      <Link href={it.href} className={cls} title={full}>
                        {body}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {ok.failed.length > 0 && (
            <p className="portal-news-failed">
              {ok.failed.map((f) => FAILED[f] ?? f).join('・')}のお知らせを読み込めませんでした。開き直すと、もう一度読み込みます。
            </p>
          )}
        </>
      )}
    </section>
  );
}
