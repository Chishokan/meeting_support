'use client';

// ヘルプデスク「研修」タブの中身。研修動画・資料は lib/training.ts、検索のそろえ方は lib/manualSearch.ts。
// 見た目と使い方はマニュアルのタブ（components/ManualBrowser.tsx）にそろえた：
// 研修ごとにまとめ、左（スマホでは上）の目次から飛べるようにし、上の検索欄と種類（動画・資料）で絞り込める。
// 動画は［この画面で再生］を押したときだけ YouTube の埋め込みを読み込む（ページを重くしないため）。

import { useEffect, useMemo, useState } from 'react';
import { normalizeForSearch, splitQuery } from '@/lib/manualSearch';
import {
  DOC_KIND_LABEL,
  TRAINING_COURSES,
  TRAINING_LESSONS,
  matchesKind,
  trainingSearchText,
  youtubeEmbedUrl,
  youtubeWatchUrl,
  type TrainingCourseId,
  type TrainingKindFilter,
  type TrainingLesson,
  type TrainingVideo,
} from '@/lib/training';

const KIND_TABS: { id: TrainingKindFilter; label: string }[] = [
  { id: 'all', label: 'すべて' },
  { id: 'video', label: '動画' },
  { id: 'doc', label: '資料' },
];

export default function TrainingBrowser() {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<TrainingKindFilter>('all');
  const [activeCourse, setActiveCourse] = useState<TrainingCourseId | null>(null);

  const words = useMemo(() => splitQuery(query), [query]);
  const filtering = words.length > 0 || kind !== 'all';

  const groups = useMemo(
    () =>
      TRAINING_COURSES.map((c) => ({
        ...c,
        items: TRAINING_LESSONS.filter((l) => {
          if (l.course !== c.id || !matchesKind(l, kind)) return false;
          if (words.length === 0) return true;
          const hay = normalizeForSearch(trainingSearchText(l, c.label));
          return words.every((w) => hay.includes(w));
        }),
      })).filter((g) => g.items.length > 0),
    [kind, words],
  );
  const hitCount = groups.reduce((n, g) => n + g.items.length, 0);

  // いま見ている研修を目次で目立たせる
  useEffect(() => {
    const els = groups
      .map((g) => document.getElementById(`tc-${g.id}`))
      .filter((el): el is HTMLElement => el !== null);
    if (els.length === 0 || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActiveCourse(top.target.id.replace(/^tc-/, '') as TrainingCourseId);
      },
      { rootMargin: '-80px 0px -55% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [groups]);

  function clearFilters() {
    setQuery('');
    setKind('all');
  }

  return (
    <div className="mb" id="tr-top">
      <div className="mb-tools">
        <label className="mb-search">
          <span className="mb-search-icon" aria-hidden="true">🔍</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="言葉で探す（例：電話、コピー機）"
            aria-label="研修を探す"
          />
        </label>
        <div className="mb-kinds" role="group" aria-label="種類で絞り込む">
          {KIND_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`mb-kind ${kind === t.id ? 'active' : ''}`}
              aria-pressed={kind === t.id}
              onClick={() => setKind(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {filtering && hitCount > 0 && (
          <p className="mb-hits">
            {hitCount} 件見つかりました
            <button type="button" className="mb-clear" onClick={clearFilters}>
              絞り込みを解除
            </button>
          </p>
        )}
      </div>

      <div className="mb-body">
        <nav className={`mb-toc ${groups.length === 0 ? 'empty' : ''}`} aria-label="目次">
          <p className="mb-toc-head">目次</p>
          <ol className="mb-toc-cats">
            {groups.map((g) => (
              <li key={g.id} className={`mb-toc-cat ${activeCourse === g.id ? 'active' : ''}`}>
                <a href={`#tc-${g.id}`} className="mb-toc-cat-link">
                  <span>{g.label}</span>
                  <span className="mb-toc-n">{g.items.length}</span>
                </a>
                <ul className="mb-toc-items">
                  {g.items.map((l) => (
                    <li key={l.id}>
                      <a href={`#t-${l.id}`} className="mb-toc-item">
                        <span className="tr-toc-no">{l.no}</span>
                        <span>{l.title}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </nav>

        <div className="mb-sections">
          {groups.length === 0 && (
            <div className="mb-empty">
              <p>「{query.trim() || KIND_TABS.find((t) => t.id === kind)?.label}」に合う研修はありませんでした。</p>
              <p>言葉を短くするか、別の言い方で探してみてください。</p>
              <button type="button" className="mb-clear" onClick={clearFilters}>
                すべての研修を出す
              </button>
            </div>
          )}
          {groups.map((g) => (
            <section key={g.id} id={`tc-${g.id}`} className="mb-section">
              <div className="mb-section-head">
                <h2>{g.label}</h2>
                <p>{g.desc}</p>
                <a href="#tr-top" className="mb-to-top">↑ 目次へ</a>
              </div>
              <ul className="manual-list">
                {g.items.map((l) => (
                  <LessonCard key={l.id} l={l} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

function LessonCard({ l }: { l: TrainingLesson }) {
  return (
    <li id={`t-${l.id}`} className="manual-item tr-item">
      <div className="manual-head">
        <span className="tr-no">No.{l.no}</span>
        <span className="manual-title">{l.title}</span>
      </div>
      {l.note && <p className="manual-desc">{l.note}</p>}
      {l.videos.map((v) => (
        <VideoBlock key={v.youtubeId} v={v} title={l.title} />
      ))}
      {l.docs.length > 0 && (
        <div className="tr-docs">
          {l.docs.map((d) => (
            <a key={d.href} className="manual-open tr-doc" href={d.href} target="_blank" rel="noopener noreferrer">
              📄 {d.label ?? '資料を開く'}
              <span className="tr-doc-kind">{DOC_KIND_LABEL[d.kind]}</span>
            </a>
          ))}
        </div>
      )}
      {l.pending && <p className="tr-pending">{l.pending}</p>}
    </li>
  );
}

function VideoBlock({ v, title }: { v: TrainingVideo; title: string }) {
  const [playing, setPlaying] = useState(false);
  return (
    <div className="tr-video">
      <div className="tr-video-bar">
        {v.label && <span className="tr-video-label">{v.label}</span>}
        {v.duration && <span className="manual-meta">動画 {v.duration}</span>}
        <button type="button" className="tr-play" aria-expanded={playing} onClick={() => setPlaying((p) => !p)}>
          {playing ? '■ 閉じる' : '▶ この画面で再生'}
        </button>
        <a className="tr-yt" href={youtubeWatchUrl(v.youtubeId)} target="_blank" rel="noopener noreferrer">
          YouTubeで開く
        </a>
      </div>
      {playing && (
        <div className="tr-frame">
          <iframe
            src={youtubeEmbedUrl(v.youtubeId)}
            title={v.label ? `${title}（${v.label}）` : title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      )}
    </div>
  );
}
