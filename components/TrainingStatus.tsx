'use client';

// ヘルプデスク「受講状況」（管理部門・管理者だけ）。全員の研修の進み具合と、出されたリフレクションを見る。
// データは /api/training/admin（lib/training.ts の summarizeUsers でまとめたもの）。

import { useEffect, useMemo, useState } from 'react';
import { dbErrorText } from '@/lib/core/dbError';
import { normalizeForSearch, splitQuery } from '@/lib/manualSearch';
import { REFLECTION_FIELDS, TRAINING_COURSES, type TrainingUserSummary } from '@/lib/training';

type Load = { kind: 'loading' } | { kind: 'ready'; users: TrainingUserSummary[] } | { kind: 'error'; message: string };

function jpDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

type Filter = 'all' | 'submitted' | 'ready' | 'doing';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'すべて' },
  { id: 'submitted', label: '提出済み' },
  { id: 'ready', label: '未提出（受講完了）' },
  { id: 'doing', label: '受講中' },
];

export default function TrainingStatus() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/training/admin', { cache: 'no-store' });
        const j = await res.json().catch(() => null);
        if (!res.ok || !j?.ok) {
          const msg =
            j?.error ??
            (j?.reason === 'not_configured'
              ? '受講の記録の置き場（データベース）がまだ用意されていません。'
              : j?.reason === 'db_error'
                ? dbErrorText(j.code ?? '', j.message ?? '')
                : '受講状況を読み込めませんでした。');
          setLoad({ kind: 'error', message: msg });
          return;
        }
        setLoad({ kind: 'ready', users: j.users ?? [] });
      } catch {
        setLoad({ kind: 'error', message: '受講状況を読み込めませんでした。' });
      }
    })();
  }, []);

  const words = useMemo(() => splitQuery(query), [query]);
  const cb = TRAINING_COURSES.find((c) => c.reflection)!;

  const users = useMemo(() => {
    if (load.kind !== 'ready') return [];
    return load.users.filter((u) => {
      const submitted = u.reflections.some((r) => r.courseId === cb.id);
      const finished = u.courses[cb.id].done === u.courses[cb.id].total;
      if (filter === 'submitted' && !submitted) return false;
      if (filter === 'ready' && (submitted || !finished)) return false;
      if (filter === 'doing' && finished) return false;
      if (words.length === 0) return true;
      const hay = normalizeForSearch(`${u.name} ${u.campus} ${u.email}`);
      return words.every((w) => hay.includes(w));
    });
  }, [load, words, filter, cb.id]);

  if (load.kind === 'loading') return <div className="mb"><div className="tr-panel tr-panel-muted">受講状況を読み込んでいます…</div></div>;
  if (load.kind === 'error') return <div className="mb"><div className="tr-panel tr-panel-warn">{load.message}</div></div>;

  const all = load.users;
  const submittedCount = all.filter((u) => u.reflections.some((r) => r.courseId === cb.id)).length;
  const finishedCount = all.filter((u) => u.courses[cb.id].done === u.courses[cb.id].total).length;

  return (
    <div className="mb">
      <div className="tr-panel">
        <p className="tr-panel-head">{cb.label}</p>
        <p className="tr-status-sum">
          受講を始めた人 <b>{all.length}</b> 人 ／ すべて受講 <b>{finishedCount}</b> 人 ／ リフレクション提出 <b>{submittedCount}</b> 人
        </p>
        <p className="tr-panel-note">記録はメールアドレスとパスワードでログインした人の分だけです（受講を始めた人だけが並びます）。</p>
      </div>

      <div className="mb-tools">
        <label className="mb-search">
          <span className="mb-search-icon" aria-hidden="true">🔍</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="名前・部門で探す" aria-label="受講者を探す" />
        </label>
        <div className="mb-kinds" role="group" aria-label="状態で絞り込む">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" className={`mb-kind ${filter === f.id ? 'active' : ''}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {users.length === 0 ? (
        <div className="mb-empty"><p>{all.length === 0 ? 'まだ受講の記録がありません。' : '条件に合う人はいません。'}</p></div>
      ) : (
        <ul className="manual-list">
          {users.map((u) => {
            const refl = u.reflections.find((r) => r.courseId === cb.id);
            const c = u.courses[cb.id];
            const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
            const isOpen = open === u.email;
            return (
              <li key={u.email} className="manual-item tr-status-item">
                <div className="tr-status-row">
                  <div className="tr-status-who">
                    <span className="manual-title">{u.name}</span>
                    <span className="manual-meta">{u.campus}</span>
                  </div>
                  <div className="tr-status-prog">
                    <div className="tr-bar"><span style={{ width: `${pct}%` }} /></div>
                    <span className={`tr-panel-count ${c.done === c.total ? 'done' : ''}`}>{c.done} / {c.total}</span>
                  </div>
                  {TRAINING_COURSES.filter((x) => !x.reflection).map((x) => (
                    <span key={x.id} className="manual-meta">{x.label} {u.courses[x.id].done}/{u.courses[x.id].total}</span>
                  ))}
                  <span className="manual-meta">最後の記録 {jpDateTime(u.lastAt)}</span>
                  {refl ? (
                    <button type="button" className="tr-confirm" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : u.email)}>
                      {isOpen ? 'リフレクションを閉じる' : `リフレクションを見る（${jpDateTime(refl.submittedAt)}）`}
                    </button>
                  ) : (
                    <span className="tr-state">{c.done === c.total ? '未提出' : '受講中'}</span>
                  )}
                </div>
                {refl && isOpen && (
                  <dl className="tr-refl-view">
                    <div>
                      <dt>研修名</dt>
                      <dd>{refl.trainingName}</dd>
                    </div>
                    <div>
                      <dt>研修日</dt>
                      <dd>{refl.trainingDate}</dd>
                    </div>
                    {REFLECTION_FIELDS.map((f) => (
                      <div key={f.key}>
                        <dt>{f.label}</dt>
                        <dd>{refl[f.key]}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
