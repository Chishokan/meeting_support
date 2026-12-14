'use client';

// ヘルプデスク「研修」タブの中身。研修動画・資料と受講チェックの決まりは lib/training.ts、検索のそろえ方は lib/manualSearch.ts。
// 見た目と使い方はマニュアルのタブ（components/ManualBrowser.tsx）にそろえた：
// 研修ごとにまとめ、左（スマホでは上）の目次から飛べるようにし、上の検索欄と種類（動画・資料）で絞り込める。
//
// 受講チェック（v1.57.0。記録は /api/training）：
//   ・動画は［この画面で再生］で YouTube の再生器（IFrame Player API）を開き、再生した秒を数える。飛ばした所は数えない。
//     長さの8割（VIDEO_DONE_RATIO）以上を再生すると済み。数えた秒は10秒ごと・止めたとき・閉じたときに送る
//   ・資料は［資料を開く］を押すと済み。動画も資料も無い研修は［確認しました］で済み
//   ・上の「受講状況」に研修ごとの進み具合。CB研のすべてにチェックが付くと、リフレクションを出せる
//   ・記録はログインで確かめたメールアドレスごと。従来のログインの人は見るだけ

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { normalizeForSearch, splitQuery } from '@/lib/manualSearch';
import { dbErrorText } from '@/lib/core/dbError';
import {
  DOC_KIND_LABEL,
  REFLECTION_FIELDS,
  REFLECTION_MAX,
  TRAINING_COURSES,
  TRAINING_LESSONS,
  VIDEO_DONE_RATIO,
  courseProgress,
  durationToSeconds,
  lessonDone,
  lessonItems,
  matchesKind,
  progressKey,
  trainingSearchText,
  youtubeWatchUrl,
  type Reflection,
  type ReflectionInput,
  type TrainingCourseId,
  type TrainingKindFilter,
  type TrainingLesson,
  type TrainingProgressMap,
  type TrainingVideo,
} from '@/lib/training';

const KIND_TABS: { id: TrainingKindFilter; label: string }[] = [
  { id: 'all', label: 'すべて' },
  { id: 'video', label: '動画' },
  { id: 'doc', label: '資料' },
];

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; verified: boolean }
  | { kind: 'error'; message: string };

type Recorder = {
  enabled: boolean;
  progress: TrainingProgressMap;
  markDone: (lessonId: string, item: string) => void;
  sendVideo: (lessonId: string, youtubeId: string, seconds: number[], duration: number) => Promise<void>;
};

function failText(j: { reason?: string; code?: string; message?: string; error?: string } | null): string {
  if (!j) return '受講の記録を読み込めませんでした。時間をおいて開き直してください。';
  if (j.error) return j.error;
  if (j.reason === 'not_configured') return '受講の記録の置き場（データベース）がまだ用意されていません。研修の動画・資料は見られます。';
  if (j.reason === 'db_error') return dbErrorText(j.code ?? '', j.message ?? '');
  return '受講の記録を読み込めませんでした。時間をおいて開き直してください。';
}

function jstToday(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
}

function jpDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function TrainingBrowser() {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<TrainingKindFilter>('all');
  const [activeCourse, setActiveCourse] = useState<TrainingCourseId | null>(null);
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });
  const [progress, setProgress] = useState<TrainingProgressMap>({});
  const [reflections, setReflections] = useState<Reflection[]>([]);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/training', { cache: 'no-store' });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) {
        setLoad({ kind: 'error', message: failText(j) });
        return;
      }
      setProgress(j.progress ?? {});
      setReflections(j.reflections ?? []);
      setLoad({ kind: 'ready', verified: j.verified === true });
    } catch {
      setLoad({ kind: 'error', message: failText(null) });
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const enabled = load.kind === 'ready' && load.verified;

  const recorder: Recorder = useMemo(
    () => ({
      enabled,
      progress,
      markDone: (lessonId, item) => {
        if (!enabled) return;
        const key = progressKey(lessonId, item);
        setProgress((p) => (p[key]?.done ? p : { ...p, [key]: { done: true } }));
        // 資料は別のタブで開くので、画面を離れても送り終えるよう keepalive にする
        fetch('/api/training', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'done', lessonId, item }),
          keepalive: true,
        }).catch(() => undefined);
      },
      sendVideo: async (lessonId, youtubeId, seconds, duration) => {
        if (!enabled || seconds.length === 0) return;
        try {
          const res = await fetch('/api/training', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ kind: 'video', lessonId, youtubeId, seconds, duration }),
            keepalive: seconds.length < 2000,
          });
          const j = await res.json().catch(() => null);
          if (j?.ok && j.item) {
            const key = progressKey(lessonId, `v:${youtubeId}`);
            setProgress((p) => ({ ...p, [key]: { done: j.item.done, watched: j.item.watched, duration: j.item.duration } }));
          }
        } catch {
          // 次に送るときにまとめて送り直す（呼ぶ側が秒を持ち続ける）
          throw new Error('send_failed');
        }
      },
    }),
    [enabled, progress],
  );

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
      <ProgressPanel load={load} progress={progress} reflections={reflections} />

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
                  {g.items.map((l) => {
                    const done = enabled && lessonDone(l, progress);
                    return (
                      <li key={l.id}>
                        <a href={`#t-${l.id}`} className={`mb-toc-item ${done ? 'tr-toc-done' : ''}`}>
                          <span className="tr-toc-no">{done ? '✓' : l.no}</span>
                          <span>{l.title}</span>
                        </a>
                      </li>
                    );
                  })}
                  {g.reflection && (
                    <li>
                      <a href={`#reflection-${g.id}`} className="mb-toc-item">
                        <span className="tr-toc-no">✎</span>
                        <span>リフレクションの提出</span>
                      </a>
                    </li>
                  )}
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
                  <LessonCard key={l.id} l={l} rec={recorder} />
                ))}
              </ul>
              {g.reflection && (
                <ReflectionPanel
                  courseId={g.id}
                  courseLabel={g.label}
                  load={load}
                  progress={progress}
                  reflection={reflections.find((r) => r.courseId === g.id) ?? null}
                  onSaved={refresh}
                />
              )}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------
// 上の「受講状況」
// ------------------------------------------------------------
function ProgressPanel({ load, progress, reflections }: { load: LoadState; progress: TrainingProgressMap; reflections: Reflection[] }) {
  if (load.kind === 'loading') return <div className="tr-panel tr-panel-muted">受講状況を読み込んでいます…</div>;
  if (load.kind === 'error') return <div className="tr-panel tr-panel-warn">{load.message}</div>;
  if (!load.verified) {
    return (
      <div className="tr-panel tr-panel-warn">
        受講の記録（チェック）は、メールアドレスとパスワードでログインすると残せます。いまは動画・資料を見ることだけできます。
      </div>
    );
  }
  return (
    <div className="tr-panel" aria-label="受講状況">
      <p className="tr-panel-head">あなたの受講状況</p>
      <div className="tr-panel-rows">
        {TRAINING_COURSES.map((c) => {
          const cp = courseProgress(c.id, progress);
          const pct = cp.total ? Math.round((cp.done / cp.total) * 100) : 0;
          const refl = reflections.find((r) => r.courseId === c.id);
          return (
            <div key={c.id} className="tr-panel-row">
              <a href={`#tc-${c.id}`} className="tr-panel-name">{c.label}</a>
              <div className="tr-bar" role="progressbar" aria-valuemin={0} aria-valuemax={cp.total} aria-valuenow={cp.done}>
                <span style={{ width: `${pct}%` }} />
              </div>
              <span className={`tr-panel-count ${cp.done === cp.total ? 'done' : ''}`}>
                {cp.done} / {cp.total}
              </span>
              {c.reflection && (
                <a href={`#reflection-${c.id}`} className={`tr-panel-refl ${refl ? 'done' : cp.left.length === 0 ? 'ready' : ''}`}>
                  {refl
                    ? `リフレクション提出済み（${jpDateTime(refl.submittedAt)}）`
                    : cp.left.length === 0
                      ? 'リフレクションを提出してください'
                      : `あと${cp.left.length}件でリフレクションを提出できます`}
                </a>
              )}
            </div>
          );
        })}
      </div>
      <p className="tr-panel-note">
        動画はこの画面で{Math.round(VIDEO_DONE_RATIO * 10)}割以上再生すると、資料は［資料を開く］を押すとチェックが付きます。
      </p>
    </div>
  );
}

// ------------------------------------------------------------
// 研修1件
// ------------------------------------------------------------
function LessonCard({ l, rec }: { l: TrainingLesson; rec: Recorder }) {
  const done = rec.enabled && lessonDone(l, rec.progress);
  const items = lessonItems(l);
  const started = rec.enabled && items.some((i) => {
    const p = rec.progress[progressKey(l.id, i)];
    return p?.done || (p?.watched ?? 0) > 0;
  });
  const confirmDone = rec.progress[progressKey(l.id, 'confirm')]?.done === true;
  return (
    <li id={`t-${l.id}`} className={`manual-item tr-item ${done ? 'tr-item-done' : ''}`}>
      <div className="manual-head">
        <span className="tr-no">No.{l.no}</span>
        <span className="manual-title">{l.title}</span>
        {rec.enabled && (
          <span className={`tr-state ${done ? 'done' : started ? 'doing' : ''}`}>{done ? '✓ 完了' : started ? '途中' : '未受講'}</span>
        )}
      </div>
      {l.note && <p className="manual-desc">{l.note}</p>}
      {l.videos.map((v) => (
        <VideoBlock key={v.youtubeId} v={v} lesson={l} rec={rec} />
      ))}
      {l.docs.length > 0 && (
        <div className="tr-docs">
          {l.docs.map((d, i) => {
            const opened = rec.progress[progressKey(l.id, `d:${i}`)]?.done === true;
            return (
              <a
                key={d.href}
                className={`manual-open tr-doc ${rec.enabled && opened ? 'opened' : ''}`}
                href={d.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => rec.markDone(l.id, `d:${i}`)}
              >
                {rec.enabled && opened ? '✓' : '📄'} {d.label ?? '資料を開く'}
                <span className="tr-doc-kind">{DOC_KIND_LABEL[d.kind]}</span>
              </a>
            );
          })}
        </div>
      )}
      {l.pending && <p className="tr-pending">{l.pending}</p>}
      {items[0] === 'confirm' && rec.enabled && (
        <div>
          <button type="button" className="tr-confirm" disabled={confirmDone} onClick={() => rec.markDone(l.id, 'confirm')}>
            {confirmDone ? '✓ 確認しました' : '確認しました'}
          </button>
        </div>
      )}
    </li>
  );
}

// ------------------------------------------------------------
// 動画（YouTube IFrame Player API で再生した秒を数える）
// ------------------------------------------------------------
type YTPlayer = {
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlaybackRate?: () => number;
  destroy: () => void;
};
type YTNamespace = {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer;
  PlayerState: { PLAYING: number; PAUSED: number; ENDED: number };
};

let ytLoading: Promise<YTNamespace> | null = null;
function loadYouTubeApi(): Promise<YTNamespace> {
  const w = window as unknown as { YT?: YTNamespace & { loaded?: number }; onYouTubeIframeAPIReady?: () => void };
  if (w.YT?.Player) return Promise.resolve(w.YT);
  if (!ytLoading) {
    ytLoading = new Promise<YTNamespace>((resolve, reject) => {
      const prev = w.onYouTubeIframeAPIReady;
      w.onYouTubeIframeAPIReady = () => {
        prev?.();
        if (w.YT) resolve(w.YT);
      };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.async = true;
      s.onerror = () => {
        ytLoading = null;
        reject(new Error('youtube_api'));
      };
      document.head.appendChild(s);
    });
  }
  return ytLoading;
}

const SEND_EVERY_MS = 10000;

function VideoBlock({ v, lesson, rec }: { v: TrainingVideo; lesson: TrainingLesson; rec: Recorder }) {
  const [playing, setPlaying] = useState(false);
  const [apiFailed, setApiFailed] = useState(false);
  const [localNew, setLocalNew] = useState(0); // まだ記録に入っていない、この画面で数えた秒
  const hostRef = useRef<HTMLDivElement | null>(null);
  const recRef = useRef(rec);
  recRef.current = rec;

  const saved = rec.progress[progressKey(lesson.id, `v:${v.youtubeId}`)];
  const known = durationToSeconds(v.duration);
  const [reportedDur, setReportedDur] = useState(0);
  const duration = known ?? saved?.duration ?? reportedDur;
  const need = duration > 0 ? Math.ceil(duration * VIDEO_DONE_RATIO) : 0;
  const watched = Math.min(duration || Infinity, (saved?.watched ?? 0) + localNew);
  const done = saved?.done === true;
  const pct = done ? 100 : need > 0 ? Math.min(99, Math.floor((watched / need) * 100)) : 0;

  useEffect(() => {
    if (!playing || !hostRef.current) return;
    let player: YTPlayer | null = null;
    let tick: ReturnType<typeof setInterval> | null = null;
    let lastT: number | null = null;
    let lastSend = Date.now();
    let cancelled = false;
    const seen = new Set<number>(); // この画面で数えた秒
    let pending: number[] = []; // まだ送っていない秒
    let sending = false;

    const flush = async () => {
      if (!recRef.current.enabled || pending.length === 0 || sending) return;
      sending = true;
      const batch = pending;
      pending = [];
      lastSend = Date.now();
      try {
        await recRef.current.sendVideo(lesson.id, v.youtubeId, batch, player?.getDuration?.() ?? 0);
        setLocalNew((n) => Math.max(0, n - batch.length));
      } catch {
        pending = [...batch, ...pending]; // 送れなかった分は次に回す
      } finally {
        sending = false;
      }
    };

    const add = (sec: number, dur: number) => {
      if (sec < 0 || (dur > 0 && sec > dur) || seen.has(sec)) return;
      seen.add(sec);
      pending.push(sec);
      setLocalNew((n) => n + 1);
    };

    const sample = () => {
      if (!player) return;
      const t = Math.floor(player.getCurrentTime());
      const dur = Math.floor(player.getDuration() || 0);
      if (dur > 0) setReportedDur(dur);
      // 1秒ごとに見る。倍速で進んだぶん（前回から3秒以内）は間も数える。それより大きく飛んだら、飛ばした所は数えない
      if (lastT !== null && t > lastT && t - lastT <= 3) {
        for (let s = lastT + 1; s <= t; s++) add(s, dur);
      } else {
        add(t, dur);
      }
      lastT = t;
      if (Date.now() - lastSend >= SEND_EVERY_MS) flush();
    };

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled || !hostRef.current) return;
        const el = document.createElement('div');
        hostRef.current.innerHTML = '';
        hostRef.current.appendChild(el);
        player = new YT.Player(el, {
          host: 'https://www.youtube-nocookie.com',
          videoId: v.youtubeId,
          width: '100%',
          height: '100%',
          playerVars: { rel: 0, playsinline: 1, modestbranding: 1 },
          events: {
            onStateChange: (e: { data: number }) => {
              if (e.data === YT.PlayerState.PLAYING) {
                lastT = null;
                if (!tick) tick = setInterval(sample, 1000);
              } else {
                if (tick) {
                  clearInterval(tick);
                  tick = null;
                }
                if (e.data === YT.PlayerState.ENDED) sample();
                flush();
              }
            },
          },
        });
      })
      .catch(() => setApiFailed(true));

    return () => {
      cancelled = true;
      if (tick) clearInterval(tick);
      flush();
      try {
        player?.destroy();
      } catch {
        // 再生器がすでに無いときは何もしない
      }
    };
  }, [playing, lesson.id, v.youtubeId]);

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
        {rec.enabled && (
          <span className={`tr-watch ${done ? 'done' : ''}`}>
            {done ? '✓ 視聴済み' : need > 0 ? `視聴 ${pct}%` : watched > 0 ? '視聴中' : ''}
          </span>
        )}
      </div>
      {rec.enabled && !done && (playing || watched > 0) && need > 0 && (
        <div className="tr-bar tr-bar-thin" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </div>
      )}
      {playing && (
        <>
          <div className="tr-frame" ref={hostRef} />
          {apiFailed && <p className="tr-pending">再生器を読み込めませんでした。［YouTubeで開く］から見てください（チェックは付きません）。</p>}
          {rec.enabled && !done && (
            <p className="tr-pending">
              {Math.round(VIDEO_DONE_RATIO * 10)}割以上再生するとチェックが付きます（飛ばした所は数えません。［YouTubeで開く］で見た分は数えません）。
            </p>
          )}
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------
// リフレクション（研修のすべてにチェックが付くと出せる）
// ------------------------------------------------------------
function ReflectionPanel({
  courseId,
  courseLabel,
  load,
  progress,
  reflection,
  onSaved,
}: {
  courseId: TrainingCourseId;
  courseLabel: string;
  load: LoadState;
  progress: TrainingProgressMap;
  reflection: Reflection | null;
  onSaved: () => Promise<void>;
}) {
  const cp = courseProgress(courseId, progress);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<ReflectionInput>(() => ({
    trainingDate: reflection?.trainingDate || jstToday(),
    summary: reflection?.summary ?? '',
    learnings: reflection?.learnings ?? '',
    actions: reflection?.actions ?? '',
  }));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const verified = load.kind === 'ready' && load.verified;

  function startEdit() {
    setForm({
      trainingDate: reflection?.trainingDate || jstToday(),
      summary: reflection?.summary ?? '',
      learnings: reflection?.learnings ?? '',
      actions: reflection?.actions ?? '',
    });
    setMsg(null);
    setEditing(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/training/reflection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courseId, ...form }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) {
        setMsg({ ok: false, text: failText(j) });
        return;
      }
      await onSaved();
      setEditing(false);
      setMsg({ ok: true, text: 'リフレクションを提出しました。' });
    } catch {
      setMsg({ ok: false, text: '提出できませんでした。通信を確かめて、もう一度押してください。' });
    } finally {
      setBusy(false);
    }
  }

  let body: React.ReactNode;
  if (!verified) {
    body = <p className="tr-refl-lock">リフレクションは、メールアドレスとパスワードでログインし、すべての研修にチェックが付くと提出できます。</p>;
  } else if (cp.left.length > 0) {
    body = (
      <>
        <p className="tr-refl-lock">
          🔒 すべての研修にチェックが付くと提出できます（あと{cp.left.length}件：
          {cp.left.map((l, i) => (
            <span key={l.id}>
              {i > 0 && '、'}
              <a href={`#t-${l.id}`}>No.{l.no}</a>
            </span>
          ))}
          ）
        </p>
      </>
    );
  } else if (reflection && !editing) {
    body = (
      <div className="tr-refl-view">
        <p className="tr-refl-meta">
          ✓ 提出済み（{jpDateTime(reflection.submittedAt)}
          {reflection.updatedAt && reflection.updatedAt !== reflection.submittedAt ? `、最後に直したのは ${jpDateTime(reflection.updatedAt)}` : ''}）
        </p>
        <dl>
          <div>
            <dt>研修名</dt>
            <dd>{reflection.trainingName || courseLabel}</dd>
          </div>
          <div>
            <dt>研修日</dt>
            <dd>{reflection.trainingDate}</dd>
          </div>
          {REFLECTION_FIELDS.map((f) => (
            <div key={f.key}>
              <dt>{f.label}</dt>
              <dd>{reflection[f.key]}</dd>
            </div>
          ))}
        </dl>
        <button type="button" className="tr-confirm" onClick={startEdit}>
          書き直す
        </button>
      </div>
    );
  } else {
    body = (
      <form className="tr-refl-form" onSubmit={submit}>
        <p className="tr-refl-ready">すべての研修にチェックが付きました。振り返りを書いて提出してください。</p>
        <label>
          <span>研修名</span>
          <input type="text" value={courseLabel} readOnly />
        </label>
        <label>
          <span>研修日</span>
          <input
            type="date"
            value={form.trainingDate}
            max={jstToday()}
            onChange={(e) => setForm({ ...form, trainingDate: e.target.value })}
            required
          />
        </label>
        {REFLECTION_FIELDS.map((f) => (
          <label key={f.key}>
            <span>{f.label}</span>
            <textarea
              value={form[f.key]}
              placeholder={f.hint}
              rows={4}
              maxLength={REFLECTION_MAX}
              onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
              required
            />
          </label>
        ))}
        <div className="tr-refl-actions">
          <button type="submit" className="manual-download" disabled={busy}>
            {busy ? '提出しています…' : reflection ? '直した内容で提出する' : '提出する'}
          </button>
          {reflection && (
            <button type="button" className="mb-clear" onClick={() => setEditing(false)} disabled={busy}>
              やめる
            </button>
          )}
        </div>
      </form>
    );
  }

  return (
    <div id={`reflection-${courseId}`} className={`tr-refl ${verified && cp.left.length === 0 ? 'open' : ''}`}>
      <h3>リフレクション（{courseLabel}）</h3>
      {body}
      {msg && <p className={`tr-refl-msg ${msg.ok ? 'ok' : 'ng'}`}>{msg.text}</p>}
    </div>
  );
}
