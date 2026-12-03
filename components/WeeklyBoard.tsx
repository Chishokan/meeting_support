'use client';

// 週礼の表（事前共有の詳細に出す、教室ごとの「生徒数」と「KKTSチェック」）。
// RED個別がスプレッドシートの週タブで書いていたものをアプリに移したもの。決まり・計算は lib/weeklyBoard.ts。
//   ・まだ保存していない週は、前の週の値が入った状態で開く（変わったところだけ直して［保存］）
//   ・生徒数は前の週より増えたら青、減ったら赤（スプレッドシートで手で塗っていたもの）
//   ・KKTS は前の週の「来週分」が今週分として並ぶ。☑は毎週付け直す
// 教室ごとに保存するので、教室の担当が同時に自分の列を直しても上書きし合わない。

import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  BOARD_GRADES,
  KKTS_TARGETS,
  boardSummary,
  campusTotal,
  checkedCount,
  delta,
  newItemId,
  rowSum,
  shortCampus,
  shortfall,
  type Board,
  type BoardShared,
  type CampusEntry,
  type KktsItem,
} from '@/lib/weeklyBoard';

type Edited = Record<string, { by: string; at: string }>;

type Loaded = {
  campuses: string[];
  board: Board;
  prev: Board | null;
  saved: boolean;
  edited: Edited;
};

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

export default function WeeklyBoard({
  preshareId,
  dept,
  onDirtyChange,
}: {
  preshareId: string;
  dept: string;
  onDirtyChange?: (dirty: boolean) => void; // 保存していない直しがあるか（閉じる前の確認に使う）
}) {
  const [data, setData] = useState<Loaded | null>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<'students' | 'kkts'>('students');
  const [dirty, setDirty] = useState<Set<string>>(new Set()); // 直した教室（'' は KKTS の項目）
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');
  const [editItems, setEditItems] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await fetch(`/api/dept-minutes/board?id=${encodeURIComponent(preshareId)}`).catch(() => null);
      const j = res ? await res.json().catch(() => null) : null;
      if (!alive) return;
      if (j?.ok) setData({ campuses: j.campuses, board: j.board, prev: j.prev, saved: j.saved, edited: j.edited ?? {} });
      else setErr(REASONS[j?.reason as string] ?? '表を読み込めませんでした。');
    })();
    return () => {
      alive = false;
    };
  }, [preshareId]);

  useEffect(() => {
    onDirtyChange?.(dirty.size > 0);
  }, [dirty, onDirtyChange]);

  const prev = data?.prev ?? null;
  const campuses = data?.campuses ?? [];

  const lastEdit = useMemo(() => {
    const all = Object.values(data?.edited ?? {}).filter((e) => e.at);
    all.sort((a, b) => b.at.localeCompare(a.at));
    return all[0];
  }, [data]);

  if (err) return <div className="wb"><p className="dm-note err">{err}</p></div>;
  if (!data) return <div className="wb"><p className="dm-hint">週礼の表を読み込み中…</p></div>;

  const board = data.board;

  function mark(key: string) {
    setDirty((d) => new Set(d).add(key));
    setNote('');
  }

  function setEntry(c: string, patch: (e: CampusEntry) => CampusEntry) {
    setData((d) => (d ? { ...d, board: { ...d.board, campuses: { ...d.board.campuses, [c]: patch(d.board.campuses[c]) } } } : d));
    mark(c);
  }

  function setShared(patch: (s: BoardShared) => BoardShared) {
    setData((d) => (d ? { ...d, board: { ...d.board, shared: patch(d.board.shared) } } : d));
    mark('');
  }

  async function save() {
    if (saving || dirty.size === 0) return;
    setSaving(true);
    setNote('保存中…');
    const keys = Array.from(dirty);
    // KKTS の項目を先に保存する（☑は項目IDに結び付くため）
    keys.sort((a, b) => (a === '' ? -1 : b === '' ? 1 : 0));
    const failed: string[] = [];
    const edited: Edited = {};
    for (const k of keys) {
      const body = { id: preshareId, campus: k, data: k ? board.campuses[k] : board.shared };
      const res = await fetch('/api/dept-minutes/board', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => null);
      const j = res ? await res.json().catch(() => null) : null;
      if (j?.ok) edited[k] = j.edited;
      else failed.push(k ? shortCampus(k) : 'KKTSの項目');
    }
    setData((d) => (d ? { ...d, saved: d.saved || Object.keys(edited).length > 0, edited: { ...d.edited, ...edited } } : d));
    setDirty(new Set(keys.filter((k) => !(k in edited))));
    setNote(failed.length > 0 ? `保存できなかったもの：${failed.join('、')}。もう一度［保存］を押してください。` : '保存しました。');
    setSaving(false);
  }

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(boardSummary(dept, board));
      setNote('表の要約をコピーしました。議事録の「報告・連絡事項」などに貼り付けられます。');
    } catch {
      setNote('コピーできませんでした。');
    }
  }

  // ---- 生徒数 ----
  const cell = (c: string, value: string, before: string | undefined, onChange: (v: string) => void, label: string) => (
    <td className={tone(delta(value, before))}>
      <input
        className="wb-num"
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^0-9０-９\-ー−－]/g, ''))}
        aria-label={`${shortCampus(c)} ${label}`}
        title={before !== undefined && before !== '' ? `前の週：${before}` : undefined}
      />
    </td>
  );

  const prevEntry = (c: string) => prev?.campuses[c];
  const totals = campuses.map((c) => campusTotal(board.campuses[c]));
  const prevTotals = campuses.map((c) => (prevEntry(c) ? campusTotal(prevEntry(c) as CampusEntry) : null));

  const students = (
    <div className="wb-scroll">
      <table className="wb-table">
        <thead>
          <tr>
            <th>学年</th>
            {campuses.map((c) => <th key={c}>{shortCampus(c)}</th>)}
            <th>合計</th>
          </tr>
        </thead>
        <tbody>
          <tr className="wb-budget">
            <th>予算</th>
            {campuses.map((c) => (
              <td key={c}>
                <input
                  className="wb-num"
                  inputMode="numeric"
                  value={board.campuses[c].budget}
                  onChange={(e) => setEntry(c, (x) => ({ ...x, budget: e.target.value.replace(/[^0-9０-９]/g, '') }))}
                  aria-label={`${shortCampus(c)} 予算`}
                />
              </td>
            ))}
            <td className="wb-sum">{rowSum(campuses.map((c) => board.campuses[c].budget)) ?? ''}</td>
          </tr>
          {BOARD_GRADES.map((g) => {
            const sum = rowSum(campuses.map((c) => board.campuses[c].grades[g]));
            const prevSum = prev ? rowSum(campuses.map((c) => prevEntry(c)?.grades[g])) : null;
            return (
              <tr key={g}>
                <th>{g}</th>
                {campuses.map((c) => (
                  <Fragment key={c}>
                    {cell(c, board.campuses[c].grades[g] ?? '', prevEntry(c)?.grades[g], (v) =>
                      setEntry(c, (x) => ({ ...x, grades: { ...x.grades, [g]: v } })), g)}
                  </Fragment>
                ))}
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
              const s = shortfall(board.campuses[c]);
              return <td key={c} className={s !== null && s < 0 ? 'down' : undefined}>{signed(s)}</td>;
            })}
            <td className="wb-sum">{signed(rowSum(campuses.map((c) => shortfall(board.campuses[c]))))}</td>
          </tr>
          <tr>
            <th>体験生</th>
            {campuses.map((c) => (
              <Fragment key={c}>
                {cell(c, board.campuses[c].trial, prevEntry(c)?.trial, (v) => setEntry(c, (x) => ({ ...x, trial: v })), '体験生')}
              </Fragment>
            ))}
            <td className="wb-sum">{rowSum(campuses.map((c) => board.campuses[c].trial)) ?? ''}</td>
          </tr>
          <tr>
            <th>当月問合せ</th>
            {campuses.map((c) => (
              <Fragment key={c}>
                {cell(c, board.campuses[c].inquiries, prevEntry(c)?.inquiries, (v) => setEntry(c, (x) => ({ ...x, inquiries: v })), '当月問合せ')}
              </Fragment>
            ))}
            <td className="wb-sum">{rowSum(campuses.map((c) => board.campuses[c].inquiries)) ?? ''}</td>
          </tr>
          <tr className="wb-memo">
            <th>メモ<br /><small>休会など</small></th>
            {campuses.map((c) => (
              <td key={c}>
                <textarea
                  value={board.campuses[c].memo}
                  rows={3}
                  maxLength={300}
                  onChange={(e) => setEntry(c, (x) => ({ ...x, memo: e.target.value }))}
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
    const items = board.shared[key];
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
      {board.shared.thisWeek.length === 0 && !editItems ? (
        <p className="dm-hint">今週の KKTS の項目がまだありません。［項目を直す］から足してください。</p>
      ) : !editItems ? (
        <div className="wb-scroll">
          <table className="wb-table wb-kkts">
            <thead>
              <tr>
                <th>対象</th>
                <th>項目</th>
                <th>KKTS</th>
                {campuses.map((c) => <th key={c}>{shortCampus(c)}</th>)}
              </tr>
            </thead>
            <tbody>
              {board.shared.thisWeek.map((it, i) => {
                const prevIt = board.shared.thisWeek[i - 1];
                return (
                  <tr key={it.id}>
                    <td className="wb-target">{prevIt && prevIt.target === it.target ? '' : it.target}</td>
                    <td>{prevIt && prevIt.target === it.target && prevIt.group === it.group ? '' : it.group}</td>
                    <td className="wb-kkts-item">{it.item}</td>
                    {campuses.map((c) => (
                      <td key={c} className={board.campuses[c].checks[it.id] ? 'wb-done' : undefined}>
                        <input
                          type="checkbox"
                          checked={Boolean(board.campuses[c].checks[it.id])}
                          onChange={(e) => setEntry(c, (x) => {
                            const checks = { ...x.checks };
                            if (e.target.checked) checks[it.id] = true;
                            else delete checks[it.id];
                            return { ...x, checks };
                          })}
                          aria-label={`${shortCampus(c)} ${it.item}`}
                        />
                      </td>
                    ))}
                  </tr>
                );
              })}
              <tr className="wb-total">
                <th colSpan={3}>チェック済み</th>
                {campuses.map((c) => (
                  <td key={c}>{checkedCount(board.shared, board.campuses[c])}／{board.shared.thisWeek.length}</td>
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
        board.shared.nextWeek.length > 0 && (
          <div className="wb-next">
            <div className="wb-items-head">来週の確認項目</div>
            <ul>
              {board.shared.nextWeek.map((it) => (
                <li key={it.id}>{[it.target, it.group, it.item].filter(Boolean).join('／')}</li>
              ))}
            </ul>
          </div>
        )
      )}
      <div className="dm-actions">
        <button className="dm-copy" onClick={() => setEditItems((v) => !v)}>{editItems ? '項目の編集を閉じる' : '項目を直す'}</button>
      </div>
    </>
  );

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
        <span className="wb-state">
          {!data.saved
            ? prev
              ? '前の週の値を入れてあります（まだ保存していません）'
              : 'まだ保存していません'
            : lastEdit
              ? `最終更新：${stamp(lastEdit.at)} ${lastEdit.by}`
              : ''}
        </span>
      </div>
      {tab === 'students' ? students : kkts}
      {tab === 'students' && (
        <p className="dm-hint">前の週より増えたところは青、減ったところは赤で出ます。セルにカーソルを合わせると前の週の値が出ます。</p>
      )}
      <div className="dm-actions">
        <button className="dm-primary" onClick={() => void save()} disabled={saving || dirty.size === 0}>
          {saving ? '保存中…' : dirty.size > 0 ? '保存' : '保存済み'}
        </button>
        <button className="dm-copy" onClick={() => void copySummary()}>議事録用に要約をコピー</button>
      </div>
      {note && <p className={`dm-note ${note.startsWith('保存できなかった') || note.startsWith('コピーできません') ? 'err' : ''}`}>{note}</p>}
    </div>
  );
}
