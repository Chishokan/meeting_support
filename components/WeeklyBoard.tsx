'use client';

// 週礼の表（事前共有の詳細に出す、教室ごとの「生徒数」と「KKTSチェック」）。
// RED個別がスプレッドシートの週タブで書いていたものをアプリに移したもの。決まり・計算は lib/weeklyBoard.ts。
//   ・まだ保存していない週は、前の週の値が入った状態で開く（変わったところだけ直せばよい）
//   ・生徒数は前の週より増えたら青、減ったら赤（スプレッドシートで手で塗っていたもの）
//   ・KKTS は前の週の「来週分」が今週分として並ぶ。☑は毎週付け直す
//
// 何人もがそれぞれの画面から同時に入力するので、次のようにして食い違いを防ぐ。
//   ・入力は少し待ってから自動で保存する。送るのは直したセルだけ（サーバが最新の行に重ねる）
//   ・数秒ごとにほかの人の保存を読み込み、自分が直していないセルに映す
//   ・同じセルを、自分が見ていた値から別の人が先に変えていたら、上書きせずに「競合」として出し、どちらにするか選んでもらう
//   ・KKTS の項目（部門で1つ）は、読んだあとに別の人が直していたら保存せず、最新の項目に入れ替えて知らせる

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BOARD_GRADES,
  KKTS_TARGETS,
  boardSummary,
  campusTotal,
  checkedCount,
  delta,
  newItemId,
  pathLabel,
  readPath,
  rowSum,
  shortCampus,
  shortfall,
  writePath,
  type Board,
  type BoardConflict,
  type BoardShared,
  type CampusEntry,
  type KktsItem,
} from '@/lib/weeklyBoard';

type EditInfo = { by: string; at: string; rev: number };
type Edited = Record<string, EditInfo>;
type Pending = Record<string, Record<string, { value: string; base: string }>>; // 教室 → セル → 直した値と、直す前に見ていた値
type Conflict = BoardConflict & { campus: string; by: string };

const SAVE_DELAY = 1200; // 入力が止まってから保存するまで（ミリ秒）
const POLL_EVERY = 8000; // ほかの人の保存を読みに行く間隔（ミリ秒）

const REASONS: Record<string, string> = {
  not_configured: '表の置き場（データベース）がまだ用意されていません。管理部門に連絡してください。',
  forbidden: 'この表は、その部門の人と管理部門だけが見られます。',
  not_found: 'この会議の事前共有が見つかりません。',
  db: '表の読み書きに失敗しました。少しおいてもう一度試してください。',
};

function stamp(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// 前の週からの増減の色（増えたら青、減ったら赤）。
function tone(d: number | null): string | undefined {
  if (d === null || d === 0) return undefined;
  return d > 0 ? 'up' : 'down';
}

function signed(n: number | null): string {
  if (n === null) return '';
  return n > 0 ? `+${n}` : String(n);
}

const shown = (v: string) => (v === 'on' ? '☑' : v === '' ? '（空欄・☐）' : v);

export default function WeeklyBoard({
  preshareId,
  dept,
  me,
  onDirtyChange,
}: {
  preshareId: string;
  dept: string;
  me?: string; // いま見ている人（最終更新が自分かどうかの表示に使う）
  onDirtyChange?: (dirty: boolean) => void; // 保存していない直しがあるか（閉じる前の確認に使う）
}) {
  const [campuses, setCampuses] = useState<string[]>([]);
  const [server, setServer] = useState<Board | null>(null); // 保存されている（と分かっている）値
  const [prev, setPrev] = useState<Board | null>(null);
  const [edited, setEdited] = useState<Edited>({});
  const [pending, setPending] = useState<Pending>({});
  const [sharedDraft, setSharedDraft] = useState<BoardShared | null>(null); // 直している途中の KKTS の項目
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<'students' | 'kkts'>('students');
  const [editItems, setEditItems] = useState(false);

  // 非同期の処理から最新の値を読むための写し
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const draftRef = useRef(sharedDraft);
  draftRef.current = sharedDraft;
  const editedRef = useRef(edited);
  editedRef.current = edited;
  const savingRef = useRef(false);
  const editItemsRef = useRef(editItems);
  editItemsRef.current = editItems;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftSeq = useRef(0); // 項目を直すたびに増やす（保存中に直されたかを見分ける）

  // ---- 読み込み ----
  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await fetch(`/api/dept-minutes/board?id=${encodeURIComponent(preshareId)}`).catch(() => null);
      const j = res ? await res.json().catch(() => null) : null;
      if (!alive) return;
      if (j?.ok) {
        setCampuses(j.campuses);
        setServer(j.board);
        setPrev(j.prev);
        setEdited(j.edited ?? {});
      } else setErr(REASONS[j?.reason as string] ?? '表を読み込めませんでした。');
    })();
    return () => {
      alive = false;
    };
  }, [preshareId]);

  const dirty = Object.values(pending).some((p) => Object.keys(p).length > 0) || sharedDraft !== null;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // ---- ほかの人の保存を映す ----
  const poll = useCallback(async () => {
    if (savingRef.current || document.visibilityState !== 'visible') return;
    const res = await fetch(`/api/dept-minutes/board?id=${encodeURIComponent(preshareId)}&poll=1`).catch(() => null);
    const j = res ? await res.json().catch(() => null) : null;
    if (!j?.ok || savingRef.current) return;
    const rows = j.rows as Record<string, { data: unknown; by: string; at: string; rev: number }>;
    const known = editedRef.current;
    const fresh = Object.entries(rows).filter(([c, r]) => r.rev > (known[c]?.rev ?? 0));
    if (fresh.length === 0) return;
    setServer((s) => {
      if (!s) return s;
      const next = { shared: s.shared, campuses: { ...s.campuses } };
      for (const [c, r] of fresh) {
        if (c === '') next.shared = r.data as BoardShared;
        else if (c in next.campuses) next.campuses[c] = r.data as CampusEntry;
      }
      return next;
    });
    setEdited((e) => ({ ...e, ...Object.fromEntries(fresh.map(([c, r]) => [c, { by: r.by, at: r.at, rev: r.rev }])) }));
  }, [preshareId]);

  useEffect(() => {
    if (!server) return;
    const t = setInterval(() => void poll(), POLL_EVERY);
    const onFocus = () => void poll();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [poll, server]);

  // ---- 保存 ----
  const save = useCallback(async () => {
    if (savingRef.current) return;
    if (timer.current) clearTimeout(timer.current);
    savingRef.current = true;
    setSaving(true);
    let failed = false;

    // KKTS の項目を先に保存する（☑は項目IDに結び付くため）
    const draft = draftRef.current;
    if (draft) {
      const seq = draftSeq.current;
      const res = await fetch('/api/dept-minutes/board', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: preshareId, campus: '', data: draft, baseRev: editedRef.current['']?.rev ?? 0 }),
      }).catch(() => null);
      const j = res ? await res.json().catch(() => null) : null;
      if (j?.ok) {
        setServer((s) => (s ? { ...s, shared: j.data } : s));
        setEdited((e) => ({ ...e, '': j.edited }));
        editedRef.current = { ...editedRef.current, '': j.edited };
        // 保存中に直していなければ、下書きを閉じる（項目の編集中は空の行が消えないよう残す）
        if (draftSeq.current === seq && !editItemsRef.current) setSharedDraft(null);
      } else if (j?.reason === 'conflict') {
        const cur = j.current as ({ data: BoardShared } & EditInfo) | null;
        if (cur) {
          setServer((s) => (s ? { ...s, shared: cur.data } : s));
          setEdited((e) => ({ ...e, '': { by: cur.by, at: cur.at, rev: cur.rev } }));
        }
        setSharedDraft(null);
        setEditItems(false);
        setNote(`KKTS の項目は、${cur?.by || 'ほかの人'}さんが先に直していました。最新の項目に入れ替えたので、必要ならもう一度直してください。`);
      } else failed = true;
    }

    // 教室ごとに、直したセルだけを送る
    for (const [c, cells] of Object.entries(pendingRef.current)) {
      const ops = Object.entries(cells).map(([path, p]) => ({ path, value: p.value, base: p.base }));
      if (ops.length === 0) continue;
      const res = await fetch('/api/dept-minutes/board', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: preshareId, campus: c, ops }),
      }).catch(() => null);
      const j = res ? await res.json().catch(() => null) : null;
      if (!j?.ok) {
        failed = true;
        continue;
      }
      const data = j.data as CampusEntry;
      const lost = (j.conflicts ?? []) as BoardConflict[];
      setServer((s) => (s ? { ...s, campuses: { ...s.campuses, [c]: data } } : s));
      if (j.edited) {
        setEdited((e) => ({ ...e, [c]: j.edited }));
        editedRef.current = { ...editedRef.current, [c]: j.edited };
      }
      // 送った値のまま変わっていないセルは片付ける。送ったあとにまた直したセルは、保存された値を土台にして残す
      setPending((pAll) => {
        const mine = { ...(pAll[c] ?? {}) };
        for (const op of ops) {
          const now = mine[op.path];
          if (!now) continue;
          if (lost.some((x) => x.path === op.path) || now.value === op.value) delete mine[op.path];
          else mine[op.path] = { value: now.value, base: readPath(data, op.path) ?? '' };
        }
        const next = { ...pAll, [c]: mine };
        pendingRef.current = next;
        return next;
      });
      if (lost.length > 0) {
        const by = j.edited?.by || editedRef.current[c]?.by || '';
        setConflicts((cs) => [...cs.filter((x) => !(x.campus === c && lost.some((l) => l.path === x.path))), ...lost.map((l) => ({ ...l, campus: c, by }))]);
      }
    }

    savingRef.current = false;
    setSaving(false);
    if (failed) setNote('保存できなかった直しがあります。通信を確かめて、もう一度［今すぐ保存］を押してください。');
  }, [preshareId]);

  const saveRef = useRef(save);
  saveRef.current = save;

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), SAVE_DELAY);
  }, [save]);

  // 詳細を閉じるときに、待っている保存があれば出してしまう
  useEffect(() => () => {
    if (timer.current) {
      clearTimeout(timer.current);
      void saveRef.current();
    }
  }, []);

  const lastEdit = useMemo(() => {
    const all = Object.values(edited).filter((e) => e?.at);
    all.sort((a, b) => b.at.localeCompare(a.at));
    return all[0];
  }, [edited]);

  if (err) return <div className="wb"><p className="dm-note err">{err}</p></div>;
  if (!server) return <div className="wb"><p className="dm-hint">週礼の表を読み込み中…</p></div>;

  // 画面に出す値＝保存されている値に、自分の直し（まだ保存していないもの）を重ねたもの
  const shared = sharedDraft ?? server.shared;
  const view: Record<string, CampusEntry> = {};
  for (const c of campuses) {
    let e = server.campuses[c];
    for (const [path, p] of Object.entries(pending[c] ?? {})) e = writePath(e, path, p.value);
    view[c] = e;
  }

  function edit(c: string, path: string, value: string) {
    setPending((pAll) => {
      const mine = { ...(pAll[c] ?? {}) };
      const base = mine[path]?.base ?? readPath(server!.campuses[c], path) ?? '';
      if (value === base) delete mine[path];
      else mine[path] = { value, base };
      const next = { ...pAll, [c]: mine };
      pendingRef.current = next;
      return next;
    });
    setNote('');
    schedule();
  }

  function setShared(patch: (s: BoardShared) => BoardShared) {
    draftSeq.current += 1;
    setSharedDraft((d) => {
      const next = patch(d ?? server!.shared);
      draftRef.current = next;
      return next;
    });
    setNote('');
    schedule();
  }

  function resolve(c: Conflict, keepMine: boolean) {
    setConflicts((cs) => cs.filter((x) => !(x.campus === c.campus && x.path === c.path)));
    if (keepMine) {
      setPending((pAll) => {
        const next = { ...pAll, [c.campus]: { ...(pAll[c.campus] ?? {}), [c.path]: { value: c.mine, base: c.theirs } } };
        pendingRef.current = next;
        return next;
      });
      schedule();
    }
  }

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(boardSummary(dept, { shared, campuses: view }));
      setNote('表の要約をコピーしました。議事録の「報告・連絡事項」などに貼り付けられます。');
    } catch {
      setNote('コピーできませんでした。');
    }
  }

  const isPending = (c: string, path: string) => Boolean(pending[c]?.[path]);
  const colTitle = (c: string) => {
    const e = edited[c];
    return e?.at ? `最終更新：${stamp(e.at)} ${e.by}` : 'まだ保存されていません';
  };

  // ---- 生徒数 ----
  const cell = (c: string, path: string, before: string | undefined, label: string) => {
    const value = readPath(view[c], path) ?? '';
    return (
      <td className={[tone(delta(value, before)), isPending(c, path) ? 'wb-pending' : ''].filter(Boolean).join(' ') || undefined}>
        <input
          className="wb-num"
          inputMode="numeric"
          value={value}
          onChange={(e) => edit(c, path, e.target.value.replace(/[^0-9０-９\-ー−－]/g, ''))}
          onBlur={() => (isPending(c, path) ? void save() : undefined)}
          aria-label={`${shortCampus(c)} ${label}`}
          title={before !== undefined && before !== '' ? `前の週：${before}` : undefined}
        />
      </td>
    );
  };

  const prevEntry = (c: string) => prev?.campuses[c];
  const totals = campuses.map((c) => campusTotal(view[c]));
  const prevTotals = campuses.map((c) => (prevEntry(c) ? campusTotal(prevEntry(c) as CampusEntry) : null));

  const students = (
    <div className="wb-scroll">
      <table className="wb-table">
        <thead>
          <tr>
            <th>学年</th>
            {campuses.map((c) => <th key={c} title={colTitle(c)}>{shortCampus(c)}</th>)}
            <th>合計</th>
          </tr>
        </thead>
        <tbody>
          <tr className="wb-budget">
            <th>予算</th>
            {campuses.map((c) => <Fragment key={c}>{cell(c, 'budget', undefined, '予算')}</Fragment>)}
            <td className="wb-sum">{rowSum(campuses.map((c) => view[c].budget)) ?? ''}</td>
          </tr>
          {BOARD_GRADES.map((g) => {
            const sum = rowSum(campuses.map((c) => view[c].grades[g]));
            const prevSum = prev ? rowSum(campuses.map((c) => prevEntry(c)?.grades[g])) : null;
            return (
              <tr key={g}>
                <th>{g}</th>
                {campuses.map((c) => <Fragment key={c}>{cell(c, `grades.${g}`, prevEntry(c)?.grades[g], g)}</Fragment>)}
                <td className={`wb-sum ${tone(delta(sum, prevSum)) ?? ''}`}>{sum ?? ''}</td>
              </tr>
            );
          })}
          <tr className="wb-total">
            <th>計</th>
            {campuses.map((c, i) => (
              <td key={c} className={tone(delta(totals[i], prevTotals[i]))}>
                {totals[i] ?? ''}
                {delta(totals[i], prevTotals[i]) ? <small>（{signed(delta(totals[i], prevTotals[i]))}）</small> : null}
              </td>
            ))}
            <td className="wb-sum">{rowSum(totals) ?? ''}</td>
          </tr>
          <tr className="wb-short">
            <th>過不足</th>
            {campuses.map((c) => {
              const s = shortfall(view[c]);
              return <td key={c} className={s !== null && s < 0 ? 'down' : undefined}>{signed(s)}</td>;
            })}
            <td className="wb-sum">{signed(rowSum(campuses.map((c) => shortfall(view[c]))))}</td>
          </tr>
          <tr>
            <th>体験生</th>
            {campuses.map((c) => <Fragment key={c}>{cell(c, 'trial', prevEntry(c)?.trial, '体験生')}</Fragment>)}
            <td className="wb-sum">{rowSum(campuses.map((c) => view[c].trial)) ?? ''}</td>
          </tr>
          <tr>
            <th>当月問合せ</th>
            {campuses.map((c) => <Fragment key={c}>{cell(c, 'inquiries', prevEntry(c)?.inquiries, '当月問合せ')}</Fragment>)}
            <td className="wb-sum">{rowSum(campuses.map((c) => view[c].inquiries)) ?? ''}</td>
          </tr>
          <tr className="wb-memo">
            <th>メモ<br /><small>休会など</small></th>
            {campuses.map((c) => (
              <td key={c} className={isPending(c, 'memo') ? 'wb-pending' : undefined}>
                <textarea
                  value={view[c].memo}
                  rows={3}
                  maxLength={300}
                  onChange={(e) => edit(c, 'memo', e.target.value)}
                  onBlur={() => (isPending(c, 'memo') ? void save() : undefined)}
                  aria-label={`${shortCampus(c)} メモ`}
                />
              </td>
            ))}
            <td />
          </tr>
        </tbody>
      </table>
    </div>
  );

  // ---- KKTS ----
  const itemsEditor = (key: 'thisWeek' | 'nextWeek', title: string) => {
    const items = shared[key];
    const update = (i: number, patch: Partial<KktsItem>) =>
      setShared((s) => ({ ...s, [key]: s[key].map((it, k) => (k === i ? { ...it, ...patch } : it)) }));
    return (
      <div className="wb-items">
        <div className="wb-items-head">{title}</div>
        {items.map((it, i) => (
          <div key={it.id} className="wb-item-row">
            <input list="wb-targets" placeholder="対象" value={it.target} onChange={(e) => update(i, { target: e.target.value })} />
            <input placeholder="項目（例：①成果共有）" value={it.group} onChange={(e) => update(i, { group: e.target.value })} />
            <input placeholder="KKTS（例：■UP/DOWN TEL）" value={it.item} onChange={(e) => update(i, { item: e.target.value })} />
            <button className="dm-copy" onClick={() => setShared((s) => ({ ...s, [key]: s[key].filter((_, k) => k !== i) }))}>削除</button>
          </div>
        ))}
        <div className="dm-actions">
          <button
            className="dm-copy"
            onClick={() => setShared((s) => {
              const last = s[key][s[key].length - 1];
              const taken = new Set([...s.thisWeek, ...s.nextWeek].map((x) => x.id));
              return { ...s, [key]: [...s[key], { id: newItemId(taken), target: last?.target ?? '', group: '', item: '' }] };
            })}
          >
            ＋ 行を足す
          </button>
          {key === 'nextWeek' && (
            <button
              className="dm-copy"
              onClick={() => setShared((s) => {
                const taken = new Set(s.thisWeek.map((x) => x.id));
                return { ...s, nextWeek: s.thisWeek.map((it) => ({ ...it, id: newItemId(taken) })) };
              })}
            >
              今週分を写す
            </button>
          )}
        </div>
      </div>
    );
  };

  const kkts = (
    <>
      {shared.thisWeek.length === 0 && !editItems ? (
        <p className="dm-hint">今週の KKTS の項目がまだありません。［項目を直す］から足してください。</p>
      ) : !editItems ? (
        <div className="wb-scroll">
          <table className="wb-table wb-kkts">
            <thead>
              <tr>
                <th>対象</th>
                <th>項目</th>
                <th>KKTS</th>
                {campuses.map((c) => <th key={c} title={colTitle(c)}>{shortCampus(c)}</th>)}
              </tr>
            </thead>
            <tbody>
              {shared.thisWeek.map((it, i) => {
                const prevIt = shared.thisWeek[i - 1];
                return (
                  <tr key={it.id}>
                    <td className="wb-target">{prevIt && prevIt.target === it.target ? '' : it.target}</td>
                    <td>{prevIt && prevIt.target === it.target && prevIt.group === it.group ? '' : it.group}</td>
                    <td className="wb-kkts-item">{it.item}</td>
                    {campuses.map((c) => {
                      const path = `checks.${it.id}`;
                      const on = Boolean(view[c].checks[it.id]);
                      return (
                        <td key={c} className={[on ? 'wb-done' : '', isPending(c, path) ? 'wb-pending' : ''].filter(Boolean).join(' ') || undefined}>
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={(e) => edit(c, path, e.target.checked ? 'on' : '')}
                            aria-label={`${shortCampus(c)} ${it.item}`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              <tr className="wb-total">
                <th colSpan={3}>チェック済み</th>
                {campuses.map((c) => (
                  <td key={c}>{checkedCount(shared, view[c])}／{shared.thisWeek.length}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      ) : null}
      <p className="dm-hint">※高校生などで対応のない場合も☑する</p>
      {editItems ? (
        <>
          {itemsEditor('thisWeek', '今週の確認項目')}
          {itemsEditor('nextWeek', '来週の確認項目（次の週の表で、今週分として並びます）')}
          <datalist id="wb-targets">{KKTS_TARGETS.map((t) => <option key={t} value={t} />)}</datalist>
        </>
      ) : (
        shared.nextWeek.length > 0 && (
          <div className="wb-next">
            <div className="wb-items-head">来週の確認項目</div>
            <ul>
              {shared.nextWeek.map((it) => (
                <li key={it.id}>{[it.target, it.group, it.item].filter(Boolean).join('／')}</li>
              ))}
            </ul>
          </div>
        )
      )}
      <div className="dm-actions">
        <button
          className="dm-copy"
          onClick={() => {
            if (editItems) {
              setEditItems(false);
              editItemsRef.current = false;
              void save();
            } else setEditItems(true);
          }}
        >
          {editItems ? '項目の編集を閉じる' : '項目を直す'}
        </button>
      </div>
    </>
  );

  const anySaved = Object.keys(edited).length > 0;
  const status = saving
    ? '保存中…'
    : dirty
      ? '入力中（自動で保存します）'
      : !anySaved
        ? prev
          ? '前の週の値を入れてあります（直すと自動で保存します）'
          : 'まだ保存していません'
        : lastEdit
          ? `保存済み　最終更新：${stamp(lastEdit.at)} ${lastEdit.by === me ? 'あなた' : lastEdit.by}`
          : '保存済み';

  return (
    <div className="wb">
      <div className="wb-head">
        <div className="wb-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'students'} className={tab === 'students' ? 'on' : ''} onClick={() => setTab('students')}>
            生徒数
          </button>
          <button role="tab" aria-selected={tab === 'kkts'} className={tab === 'kkts' ? 'on' : ''} onClick={() => setTab('kkts')}>
            KKTSチェック
          </button>
        </div>
        <span className="wb-state">{status}</span>
      </div>
      {conflicts.length > 0 && (
        <div className="wb-conflicts" role="alert">
          <div className="wb-items-head">ほかの人と同じところを直していました。どちらにするか選んでください</div>
          {conflicts.map((c) => (
            <div key={`${c.campus}/${c.path}`} className="wb-conflict">
              <span>
                {shortCampus(c.campus)}の「{pathLabel(c.path, shared)}」：{c.by || 'ほかの人'}さんの値 <b>{shown(c.theirs)}</b>
                ／あなたの入力 <b>{shown(c.mine)}</b>
              </span>
              <button className="dm-copy" onClick={() => resolve(c, false)}>{c.by || '相手'}さんの値にする</button>
              <button className="dm-copy" onClick={() => resolve(c, true)}>自分の値にする</button>
            </div>
          ))}
        </div>
      )}
      {tab === 'students' ? students : kkts}
      {tab === 'students' && (
        <p className="dm-hint">
          前の週より増えたところは青、減ったところは赤で出ます。セルにカーソルを合わせると前の週の値が出ます。
          入力は自動で保存され、ほかの人の入力も数秒で映ります。
        </p>
      )}
      <div className="dm-actions">
        <button className="dm-primary" onClick={() => void save()} disabled={saving || !dirty}>
          {saving ? '保存中…' : dirty ? '今すぐ保存' : '保存済み'}
        </button>
        <button className="dm-copy" onClick={() => void copySummary()}>議事録用に要約をコピー</button>
      </div>
      {note && <p className={`dm-note ${note.startsWith('保存できなかった') || note.startsWith('コピーできません') || note.startsWith('KKTS') ? 'err' : ''}`}>{note}</p>}
    </div>
  );
}
