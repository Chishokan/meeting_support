'use client';

// 総合画面（メニュー）上部の「新着のお知らせ」。決まりは lib/portalNews.ts、集めるのは app/api/news。
// 枠には3〜4行だけ見せ、ほかは枠の中をスクロールして見る（app/globals.css の「新着のお知らせ」）。
// 押すと、議事録・事前共有はダッシュボードでその詳細が開き、数値報告の期限は「数値報告」が開く。

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { SkLines } from '@/components/Skeleton';
import { NEWS_DAYS, isNewItem, jstToday, newsDate, type NewsItem, type NewsKind } from '@/lib/portalNews';

const TAG: Record<NewsKind, string> = { minutes: '議事録', preshare: '事前共有', numbers: '数値報告' };
const FAILED: Record<string, string> = { minutes: '議事録', preshare: '事前共有', numbers: '数値報告の期限' };

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; items: NewsItem[]; today: string; failed: string[] };

export default function PortalNews() {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/news', { cache: 'no-store' });
        const j = await res.json().catch(() => null);
        if (!alive) return;
        if (j?.ok && Array.isArray(j.items)) {
          setState({
            status: 'ok',
            items: j.items as NewsItem[],
            today: typeof j.today === 'string' ? j.today : jstToday(),
            failed: Array.isArray(j.failed) ? (j.failed as string[]) : [],
          });
        } else {
          setState({
            status: 'error',
            message: j?.reason === 'not_configured' ? 'お知らせの連携（Apps Script）が未設定です。' : 'お知らせを読み込めませんでした。',
          });
        }
      } catch {
        if (alive) setState({ status: 'error', message: 'お知らせを読み込めませんでした。' });
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const count = state.status === 'ok' ? state.items.length : 0;

  return (
    <section className="portal-news" aria-labelledby="portal-news-title">
      <div className="portal-news-head">
        <h2 id="portal-news-title">新着のお知らせ</h2>
        {count > 0 && <span className="portal-news-count">{count}件</span>}
        {count > 4 && <span className="portal-news-hint">枠の中をスクロールすると続きが見られます</span>}
      </div>

      {state.status === 'loading' && (
        <div className="portal-news-empty">
          <SkLines lines={3} label="お知らせを読み込み中" />
        </div>
      )}
      {state.status === 'error' && <p className="portal-news-empty">{state.message}</p>}
      {state.status === 'ok' && (
        <>
          {state.items.length === 0 ? (
            // 読み込めなかったものがあるときは「新着はありません」と言い切らない（下の一言だけ出す）
            state.failed.length === 0 && <p className="portal-news-empty">この{NEWS_DAYS}日間の新着はありません。</p>
          ) : (
            // 枠の中だけスクロールする。キーボードでもスクロールできるよう tabIndex を付ける。
            <ul className="portal-news-list" tabIndex={0} aria-label="新着のお知らせの一覧">
              {state.items.map((it) => {
                const isNew = isNewItem(it, state.today);
                const full = [it.campus, it.text, it.note, it.by && `（${it.by}）`].filter(Boolean).join(' ');
                return (
                  <li key={it.key}>
                    <Link href={it.href} className={`portal-news-item k-${it.kind}${it.urgent ? ' urgent' : ''}`} title={full}>
                      <span className="news-date">{it.urgent ? '期限' : newsDate(it.at)}</span>
                      <span className={`news-tag k-${it.kind}`}>{TAG[it.kind]}</span>
                      <span className="news-body">
                        {it.campus && <b className="news-campus">{it.campus}</b>}
                        <span className="news-text">{it.text}</span>
                        {it.note && <span className="news-note">{it.note}</span>}
                        {it.by && <span className="news-by">（{it.by}）</span>}
                      </span>
                      {isNew && <span className="news-new">NEW</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {state.failed.length > 0 && (
            <p className="portal-news-failed">
              {state.failed.map((f) => FAILED[f] ?? f).join('・')}のお知らせを読み込めませんでした。開き直すと、もう一度読み込みます。
            </p>
          )}
        </>
      )}
    </section>
  );
}
