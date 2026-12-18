'use client';

// 通知表一覧（/tsuchihyo）。名簿の全員を並べ、9教科の評定・合計・前の学期との差・提出状況を見る。
// まだ出していない生徒が空欄で分かる（催促の相手がそのまま出る）。手入力・修正・削除・CSV の書き出しもここで行う。

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  GRADES, SUBJECTS, SUBJECT_KEYS, SUBJECT_NAMES, cleanRatings, listRows, rowsToCsv, submitRate, total5, total9,
  type ListRow, type Ratings, type TsuRecord,
} from '@/lib/tsuchihyo/model';
import { PageHead, downloadCsv, pct } from './MoshiShared';
import { RatingInputs, TsuStateNote, YearTermPick, filledText, hasBad, imageUrl, toText, tsuReason, useTsuData, useYearTerm, type RatingText } from './TsuchihyoShared';

type Show = 'all' | 'todo' | 'done';

export default function TsuchihyoListUI({ name }: { name: string }) {
  const { state, reload, putRecord, dropRecord } = useTsuData();
  const { year, term, setYear, setTerm } = useYearTerm();
  const [campus, setCampus] = useState('');
  const [grade, setGrade] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [editing, setEditing] = useState<{ studentId: string; text: RatingText } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const students = state.status === 'ready' ? state.students : [];
  const records = state.status === 'ready' ? state.records : [];
  const pending = state.status === 'ready' ? state.intakes.filter((i) => i.year === year && i.term === term).length : 0;
  const campuses = useMemo(() => [...new Set(students.map((st) => st.campus))], [students]);

  const allRows = useMemo(() => listRows(students, records, year, term), [students, records, year, term]);
  const scoped = useMemo(
    () => allRows.filter((r) => (!campus || r.student.campus === campus) && (!grade || r.student.grade === grade)),
    [allRows, campus, grade],
  );
  const rows = useMemo(() => scoped.filter((r) => show === 'all' || (show === 'done') === !!r.record), [scoped, show]);
  const rate = submitRate(scoped);
  const byCampus = useMemo(
    () => campuses.map((c) => ({ campus: c, ...submitRate(allRows.filter((r) => r.student.campus === c && (!grade || r.student.grade === grade))) })),
    [campuses, allRows, grade],
  );

  async function save(row: ListRow) {
    if (!editing) return;
    const c = cleanRatings(editing.text);
    if (!c.ok) return;
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch('/api/tsuchihyo/records', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, term, studentId: row.student.studentId, ratings: c.value, source: row.record?.source ?? '手入力' }),
      });
      const j = await res.json().catch(() => null);
      if (!j?.ok || !j.item) { setMsg(tsuReason(j?.reason ?? 'upstream_error')); return; }
      putRecord(j.item as TsuRecord);
      setEditing(null);
    } catch {
      setMsg(tsuReason('network_error'));
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: ListRow) {
    if (!row.record) return;
    if (!window.confirm(`${row.student.name} さんの ${year}年度 ${term} の通知表を消します。よろしいですか？`)) return;
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch('/api/tsuchihyo/records', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [row.record.id] }) });
      const j = await res.json().catch(() => null);
      if (!j?.ok) { setMsg(tsuReason(j?.reason ?? 'upstream_error')); return; }
      dropRecord(row.record.id);
    } catch {
      setMsg(tsuReason('network_error'));
    } finally {
      setBusy(false);
    }
  }

  function cell(r: Ratings, prev: Ratings | null | undefined, k: (typeof SUBJECT_KEYS)[number]) {
    const v = r[k];
    const p = prev?.[k];
    const cls = v == null || p == null || v === p ? '' : v > p ? 'up' : 'down';
    return <td key={k} className={`num ts-cell ${cls}`} title={p != null && v != null && v !== p ? `前の学期 ${p}` : undefined}>{v ?? ''}</td>;
  }

  return (
    <div className="ms">
      <PageHead title="通知表｜一覧" desc="生徒ごとの9教科の評定と提出状況です。空欄の生徒は、まだ通知表が出ていません。" name={name} />
      <div className="ms-body">
        <TsuStateNote state={state} onRetry={reload} />
        {state.status === 'ready' ? (
          <>
            <div className="ms-field-row">
              <YearTermPick year={year} term={term} onYear={setYear} onTerm={setTerm} />
              <label className="ms-field"><span>校舎</span>
                <select value={campus} onChange={(e) => setCampus(e.target.value)}>
                  <option value="">すべて</option>
                  {campuses.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="ms-field"><span>学年</span>
                <select value={grade} onChange={(e) => setGrade(e.target.value)}>
                  <option value="">すべて</option>
                  {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </label>
              <label className="ms-field"><span>表示</span>
                <select value={show} onChange={(e) => setShow(e.target.value as Show)}>
                  <option value="all">全員</option>
                  <option value="todo">未提出だけ</option>
                  <option value="done">提出済みだけ</option>
                </select>
              </label>
            </div>

            {pending > 0 ? (
              <p className="ms-notice warn">生徒・保護者から届いた確認待ちが {pending} 件あります。<Link href="/tsuchihyo/import">取り込みの画面で確定する</Link></p>
            ) : null}
            {state.noId > 0 ? <p className="ms-notice warn">名簿に student_id の無い生徒が {state.noId} 人います。その生徒はこの一覧に出ません。</p> : null}

            <p className="ts-rate">
              提出 <b>{rate.done}</b> / {rate.all} 人（{pct(rate.rate)}）
              <span className="ms-muted">　{byCampus.map((c) => `${c.campus} ${c.done}/${c.all}`).join('　')}</span>
            </p>
            <div className="ms-actions">
              <button type="button" className="ms-btn ms-btn-sub" disabled={!scoped.length} onClick={() => downloadCsv(`通知表_${year}年度${term}${campus ? `_${campus}` : ''}.csv`, rowsToCsv(scoped, year, term))}>CSV を書き出す</button>
              <Link className="ms-btn ms-btn-sub" href="/tsuchihyo/import">取り込みへ</Link>
              <button type="button" className="ms-btn ms-btn-sub" onClick={() => void reload()}>読み込み直す</button>
              {msg ? <span className="ts-err" role="alert">{msg}</span> : null}
            </div>

            <div className="ts-table-wrap">
              <table className="ms-table ts-table">
                <thead>
                  <tr>
                    <th>校舎</th><th>学年</th><th>氏名</th>
                    {SUBJECTS.map((x) => <th key={x.key} className="num">{x.name}</th>)}
                    <th className="num">9教科</th><th className="num">5教科</th><th>前の学期から</th><th>入力</th><th></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const { student: st, record, prev, diff } = row;
                    const isEdit = editing?.studentId === st.studentId;
                    if (isEdit && editing) return (
                      <tr key={st.studentId} className="ts-editing">
                        <td>{st.campus}</td><td>{st.grade}</td><td>{st.name}</td>
                        <td colSpan={SUBJECTS.length + 3}>
                          <RatingInputs value={editing.text} onChange={(text) => setEditing({ studentId: st.studentId, text })} prev={prev?.ratings ?? null} disabled={busy} />
                        </td>
                        <td colSpan={2}>
                          <button type="button" className="ms-btn" disabled={busy || hasBad(editing.text) || filledText(editing.text) === 0} onClick={() => void save(row)}>{busy ? '保存中…' : '保存'}</button>{' '}
                          <button type="button" className="ms-btn ms-btn-sub" disabled={busy} onClick={() => setEditing(null)}>やめる</button>
                        </td>
                      </tr>
                    );
                    return (
                      <tr key={st.studentId} className={record ? '' : 'ts-todo'}>
                        <td>{st.campus}</td><td>{st.grade}</td><td>{st.name}</td>
                        {record ? SUBJECT_KEYS.map((k) => cell(record.ratings, prev?.ratings, k)) : <td colSpan={SUBJECTS.length} className="ms-muted">未提出</td>}
                        <td className="num">{record ? total9(record.ratings) ?? '' : ''}</td>
                        <td className="num">{record ? total5(record.ratings) ?? '' : ''}</td>
                        <td className="ts-diff">
                          {diff.up.length ? <span className="up">↑ {diff.up.map((k) => SUBJECT_NAMES[k]).join('・')}</span> : null}
                          {diff.down.length ? <span className="down">↓ {diff.down.map((k) => SUBJECT_NAMES[k]).join('・')}</span> : null}
                        </td>
                        <td className="ms-muted">{record ? record.source : ''}</td>
                        <td className="ts-ops">
                          <button type="button" className="ts-link" disabled={busy} onClick={() => { setMsg(''); setEditing({ studentId: st.studentId, text: toText(record?.ratings) }); }}>{record ? '直す' : '手で入れる'}</button>
                          {record?.fileId ? <a className="ts-link" href={imageUrl(record.fileId)} target="_blank" rel="noreferrer">写真</a> : null}
                          {record ? <button type="button" className="ts-link danger" disabled={busy} onClick={() => void remove(row)}>消す</button> : null}
                        </td>
                      </tr>
                    );
                  })}
                  {!rows.length ? <tr><td colSpan={SUBJECTS.length + 8} className="ms-muted">あてはまる生徒がいません。</td></tr> : null}
                </tbody>
              </table>
            </div>
            <p className="ms-fine">評定の色：前の学期より上がった教科は緑、下がった教科は赤。9教科・5教科の合計は、教科がそろったときだけ出ます。</p>
          </>
        ) : null}
      </div>
    </div>
  );
}
