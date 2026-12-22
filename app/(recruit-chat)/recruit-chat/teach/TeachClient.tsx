'use client';

import { useCallback, useEffect, useState } from 'react';
import { LEVELS, LESSON_MAX, type Growth } from '@/lib/recruitChat/growth';
import { PAGES, pageKeyOf } from '@/lib/recruitChat/guard';
import type { LessonRow } from '@/lib/recruitChat/store';

const NAVY = '#0E2C44';
const BLUE = '#005D97';
const YELLOW = '#F9CC01';

function when(v: string | null): string {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

const box: React.CSSProperties = { background: '#fff', border: '1px solid #e3e8ed', borderRadius: 12, padding: 16, margin: '0 0 12px' };
const btn = (bg: string, fg = '#fff'): React.CSSProperties => ({
  border: 0,
  borderRadius: 8,
  padding: '8px 14px',
  background: bg,
  color: fg,
  fontSize: 14,
  fontWeight: 700,
  cursor: 'pointer',
});
const area: React.CSSProperties = {
  width: '100%',
  minHeight: 84,
  padding: 10,
  border: '1px solid #c9d3dc',
  borderRadius: 8,
  fontSize: 15,
  lineHeight: 1.6,
  fontFamily: 'inherit',
  boxSizing: 'border-box',
};

export default function TeachClient({ name }: { name: string }) {
  const [lessons, setLessons] = useState<LessonRow[]>([]);
  const [growth, setGrowth] = useState<Growth | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(0);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [editing, setEditing] = useState<Record<number, boolean>>({});
  const [newQ, setNewQ] = useState('');
  const [newA, setNewA] = useState('');
  const [done, setDone] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/recruit-chat/lessons', { cache: 'no-store' });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || '読み込めませんでした。');
      setLessons(j.lessons);
      setGrowth(j.growth);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '読み込めませんでした。');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function act(body: Record<string, unknown>, id: number, message: string) {
    setBusy(id);
    setDone('');
    try {
      const r = await fetch('/api/recruit-chat/lessons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || '保存できませんでした。');
      setDone(message);
      setEditing((e) => ({ ...e, [id]: false }));
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存できませんでした。');
      return false;
    } finally {
      setBusy(0);
    }
  }

  const open = lessons.filter((l) => l.status === 'open');
  const taught = lessons.filter((l) => l.status === 'taught');
  const skipped = lessons.filter((l) => l.status === 'skipped');
  const level = growth?.level ?? 1;

  const answerBox = (l: LessonRow, label: string) => (
    <div style={{ marginTop: 10 }}>
      <textarea
        style={area}
        maxLength={LESSON_MAX.answer}
        placeholder="ショウに教える答え（例：駐車場は校舎の近くに無料のものがあります。くわしくは採用LINEで）"
        value={drafts[l.id] ?? (l.status === 'taught' ? l.answer : '')}
        onChange={(e) => setDrafts((d) => ({ ...d, [l.id]: e.target.value }))}
        aria-label={`「${l.question}」に教える答え`}
      />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        <button
          type="button"
          style={btn(NAVY)}
          disabled={busy === l.id}
          onClick={() => act({ action: 'teach', id: l.id, answer: drafts[l.id] ?? l.answer }, l.id, '教えました。1分ほどで採用サイトのショウが使い始めます。')}
        >
          {label}
        </button>
        {l.status === 'open' && (
          <button type="button" style={btn('#eef3f7', NAVY)} disabled={busy === l.id} onClick={() => act({ action: 'skip', id: l.id }, l.id, '教えない質問にしました。')}>
            教えない
          </button>
        )}
        {l.status === 'taught' && (
          <button type="button" style={btn('#eef3f7', NAVY)} onClick={() => setEditing((e) => ({ ...e, [l.id]: false }))}>
            やめる
          </button>
        )}
      </div>
    </div>
  );

  const removeBtn = (l: LessonRow) => (
    <button
      type="button"
      style={{ ...btn('transparent', '#b3261e'), padding: '4px 6px', fontWeight: 400, fontSize: 13 }}
      disabled={busy === l.id}
      onClick={() => {
        if (window.confirm('この質問を消しますか？（元に戻せません）')) act({ action: 'delete', id: l.id }, l.id, '消しました。');
      }}
    >
      消す
    </button>
  );

  return (
    <main style={{ maxWidth: 820, margin: '0 auto', padding: '28px 18px 120px', lineHeight: 1.7, color: '#1f2a33', background: '#FAFBF6', minHeight: '100vh' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, margin: '0 0 6px' }}>
        <span style={{ width: 64, height: 64, borderRadius: '50%', background: '#fff', border: '1px solid #e3e8ed', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/recruit-chat/sho/lv${level}.svg`} alt="" width={58} height={58} />
        </span>
        <div>
          <h1 style={{ fontSize: 22, margin: 0, color: NAVY }}>ショウに教える</h1>
          <div style={{ fontSize: 14, color: '#4a5a68' }}>
            {growth
              ? `いまの姿：Lv.${growth.level} ${growth.name}・これまでに答えた質問 ${growth.answered}件` +
                (growth.next === null ? '' : `・次の姿まであと${growth.toNext}問`)
              : '採用チャット（採用サイトの「AIに質問」）'}
          </div>
        </div>
      </div>
      <p style={{ margin: '10px 0 18px', fontSize: 14 }}>
        採用サイトのショウが、資料に無くて答えられなかった質問です。答えを書いて「教える」と、次からショウがその答えを使います（1分ほどで反映）。
        時給などの条件は、募集ページと食い違わないように書いてください。その人ごとに決まること（その人のシフト・採用の可否など）は「教えない」にします。
      </p>
      <div style={{ fontSize: 12.5, color: '#6b7783', margin: '-8px 0 18px' }}>
        育ち方：{LEVELS.map((l) => `Lv.${l.level} ${l.name}（${l.from}問〜）`).join('　')}　／　ログイン中：{name}
      </div>

      {error && <div style={{ ...box, borderColor: '#f2b8b5', background: '#fdecea' }}>{error}</div>}
      {done && <div style={{ ...box, borderColor: '#bfe3c8', background: '#eef9f0' }}>{done}</div>}
      {loading && !lessons.length && <p>読み込み中…</p>}

      <h2 style={{ fontSize: 17, margin: '22px 0 10px', color: NAVY }}>答えられなかった質問（{open.length}件）</h2>
      {!loading && !open.length && <p style={{ fontSize: 14, color: '#4a5a68' }}>いまはありません。</p>}
      {open.map((l) => (
        <div key={l.id} style={{ ...box, borderLeft: `4px solid ${YELLOW}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5, color: '#6b7783' }}>
            <span>
              {when(l.createdAt)}・{PAGES[pageKeyOf(l.page)]}
            </span>
            {removeBtn(l)}
          </div>
          <div style={{ fontSize: 16, fontWeight: 700, margin: '4px 0' }}>{l.question}</div>
          <details style={{ fontSize: 13, color: '#4a5a68' }}>
            <summary style={{ cursor: 'pointer' }}>そのときのショウの答え</summary>
            <div style={{ whiteSpace: 'pre-wrap', marginTop: 6 }}>{l.aiAnswer}</div>
          </details>
          {answerBox(l, '教える')}
        </div>
      ))}

      <h2 style={{ fontSize: 17, margin: '28px 0 10px', color: NAVY }}>教えたこと（{taught.length}件）</h2>
      {!loading && !taught.length && <p style={{ fontSize: 14, color: '#4a5a68' }}>まだありません。</p>}
      {taught.map((l) => (
        <div key={l.id} style={{ ...box, borderLeft: `4px solid ${BLUE}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5, color: '#6b7783' }}>
            <span>
              {when(l.taughtAt)}・{l.taughtBy || '—'}が教えた
            </span>
            <span>
              {!editing[l.id] && (
                <button type="button" style={{ ...btn('transparent', BLUE), padding: '4px 6px', fontWeight: 400, fontSize: 13 }} onClick={() => setEditing((e) => ({ ...e, [l.id]: true }))}>
                  直す
                </button>
              )}
              <button
                type="button"
                style={{ ...btn('transparent', '#4a5a68'), padding: '4px 6px', fontWeight: 400, fontSize: 13 }}
                disabled={busy === l.id}
                onClick={() => act({ action: 'skip', id: l.id }, l.id, 'この答えを使うのをやめました。')}
              >
                使うのをやめる
              </button>
              {removeBtn(l)}
            </span>
          </div>
          <div style={{ fontSize: 15, fontWeight: 700, margin: '4px 0' }}>Q：{l.question}</div>
          {editing[l.id] ? answerBox(l, '直して教える') : <div style={{ whiteSpace: 'pre-wrap', fontSize: 15 }}>A：{l.answer}</div>}
        </div>
      ))}

      <h2 style={{ fontSize: 17, margin: '28px 0 10px', color: NAVY }}>聞かれる前に教えておく</h2>
      <div style={box}>
        <input
          style={{ ...area, minHeight: 0, height: 42 }}
          maxLength={LESSON_MAX.question}
          placeholder="質問（例：車で通勤できますか？）"
          value={newQ}
          onChange={(e) => setNewQ(e.target.value)}
          aria-label="教えておく質問"
        />
        <textarea
          style={{ ...area, marginTop: 8 }}
          maxLength={LESSON_MAX.answer}
          placeholder="答え"
          value={newA}
          onChange={(e) => setNewA(e.target.value)}
          aria-label="教えておく答え"
        />
        <div style={{ marginTop: 8 }}>
          <button
            type="button"
            style={btn(NAVY)}
            disabled={busy === -1}
            onClick={async () => {
              if (await act({ action: 'add', question: newQ, answer: newA }, -1, '教えました。1分ほどで採用サイトのショウが使い始めます。')) {
                setNewQ('');
                setNewA('');
              }
            }}
          >
            教える
          </button>
        </div>
      </div>

      {skipped.length > 0 && (
        <details style={{ marginTop: 24 }}>
          <summary style={{ cursor: 'pointer', fontSize: 15, color: NAVY, fontWeight: 700 }}>教えない質問（{skipped.length}件）</summary>
          {skipped.map((l) => (
            <div key={l.id} style={{ ...box, marginTop: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5, color: '#6b7783' }}>
                <span>
                  {when(l.createdAt)}・{PAGES[pageKeyOf(l.page)]}
                </span>
                {removeBtn(l)}
              </div>
              <div style={{ fontSize: 15, margin: '4px 0' }}>{l.question}</div>
              {answerBox(l, '教える')}
            </div>
          ))}
        </details>
      )}
    </main>
  );
}
