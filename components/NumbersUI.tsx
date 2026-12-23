'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEPARTMENTS,
  EVENT_GUIDES,
  NUMBER_FORMS,
  campusesFor,
  fieldsFor,
  unitLabel,
  cellKey,
  defaultPeriod,
  displayRows,
  periodOptions,
  sumBreakdown,
  type NumberCol,
  type NumberEntry,
  type NumberField,
  type NumberValues,
  type ReportKind,
} from '@/lib/numberReports';
import { nextStudents, putStudents, sameStudents, studentValues } from '@/lib/numberDefaults';
import { useModalDismiss } from '@/lib/useModalDismiss';
import { hasWeeklyBoard, type LatestStudents } from '@/lib/weeklyBoard';

const KINDS: ReportKind[] = ['monthly', 'season'];
const KIND_STORE = 'chishokan_numbers_kind';

// 会議AIでこの数値を読むモード名（登録完了の案内に使う）。
const CHAT_MODE_LABEL: Record<ReportKind, string> = {
  monthly: '月次報告',
  season: '講習の結果報告',
};

function fmtDate(s: string) {
  const m = s.match(/(\d{1,4})[/-](\d{1,2})[/-](\d{1,2})/);
  return m ? `${Number(m[2])}/${Number(m[3])}` : s;
}

function reasonText(reason: string | undefined): string {
  if (reason === 'not_configured') return 'スプレッドシート連携（Apps Script）が未設定です。';
  if (reason === 'apps_script_outdated') {
    return 'Apps Script が古い版のままです。apps_script/Code.gs を貼り直して「新しいデプロイ」をしてください。';
  }
  return `理由：${reason ?? '不明'}`;
}

// 内訳の列（元の画面の列と、その学年別の内訳を持つ隠し項目）。
type BreakdownCol = { col: NumberCol; bf: NumberField };

// 学年別の人数を入れるポップアップ。1つの項目（生徒数・入会）の内訳列（例：月末と昨年同月）を並べて入れる。
// 「決定」で各列の合計を元の画面の欄に入れる。
function BreakdownModal({
  title,
  cols,
  values,
  onSave,
  onClose,
}: {
  title: string;
  cols: BreakdownCol[];
  values: NumberValues;
  onSave: (next: NumberValues) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<NumberValues>(() => {
    const d: NumberValues = {};
    for (const { bf } of cols) for (const c of bf.cols) d[cellKey(bf, c)] = values[cellKey(bf, c)] ?? '';
    return d;
  });
  const close = useCallback(() => onClose(), [onClose]);
  useModalDismiss(close);
  const grades = cols[0]?.bf.cols ?? [];

  return (
    <div className="dm-modal-bg" onClick={close}>
      <div
        className="dm-modal num-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dm-modal-head">
          <div>
            <div className="dm-modal-sub">学年ごとの人数を入れてください（いない学年は空欄で構いません）</div>
            <h2>{title}</h2>
          </div>
          <button className="dm-modal-close" onClick={close} aria-label="閉じる">×</button>
        </div>
        <div className="dm-modal-body">
          <table className="num-grade-table">
            <thead>
              <tr>
                <th scope="col">学年</th>
                {cols.map(({ col }) => (
                  <th key={col.key} scope="col">{col.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grades.map((g) => (
                <tr key={g.key}>
                  <th scope="row">{g.label}</th>
                  {cols.map(({ col, bf }) => {
                    const c = bf.cols.find((x) => x.key === g.key)!;
                    const key = cellKey(bf, c);
                    return (
                      <td key={col.key}>
                        <input
                          type="text"
                          inputMode="numeric"
                          aria-label={`${g.label} ${col.label}`}
                          value={draft[key] ?? ''}
                          onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                          placeholder="○"
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">合計</th>
                {cols.map(({ col, bf }) => {
                  const total = sumBreakdown(bf, draft);
                  return (
                    <td key={col.key}>
                      <b>{total || '—'}</b>{total ? ' 名' : ''}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="dm-modal-foot">
          <button className="dm-modal-edit" onClick={close}>キャンセル</button>
          <button className="dm-modal-done" onClick={() => onSave(draft)}>決定</button>
        </div>
      </div>
    </div>
  );
}

export default function NumbersUI({ name, campus }: { name: string; campus: string }) {
  const [kind, setKind] = useState<ReportKind>('monthly');
  const [period, setPeriod] = useState(() => defaultPeriod('monthly'));
  const [dept, setDept] = useState(DEPARTMENTS.includes(campus) ? campus : DEPARTMENTS[0] ?? '');
  const [site, setSite] = useState('');
  const [values, setValues] = useState<NumberValues>({});
  const [entries, setEntries] = useState<NumberEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [note, setNote] = useState('');
  // 内訳ポップアップを開いている列（開いていなければ null）。
  const [breakdownOf, setBreakdownOf] = useState<NumberField | null>(null);

  // 週礼の表の生徒数（教室ごと）。key は取ってきた部門と対象月。
  const [students, setStudents] = useState<{ key: string; items: Record<string, LatestStudents> }>({ key: '', items: {} });
  // 直前に生徒数を自動で入れた教室と、その人数。
  const filled = useRef<{ place: string; auto: NumberValues }>({ place: '', auto: {} });
  // 「この内容を読み込んで修正」で開いた登録（対象月・部門・教室）。登録済みの人数を週礼の人数で上書きしないため。
  const opened = useRef('');

  const form = NUMBER_FORMS[kind];
  // 週礼の表がある部門の月次だけ、生徒数（月末・目標）の初期値を取ってくる（lib/numberDefaults.ts）。
  const studentsKey = kind === 'monthly' && hasWeeklyBoard(dept) ? `${dept}/${period}` : '';
  const latest = studentsKey && students.key === studentsKey ? students.items[site] : undefined;
  const shown = entries.filter((e) => e.period === period);

  async function load(k: ReportKind) {
    setNote('');
    try {
      const res = await fetch(`/api/numbers?kind=${k}`);
      const j = await res.json().catch(() => ({}));
      if (j?.ok && Array.isArray(j.items)) setEntries(j.items as NumberEntry[]);
      else {
        setEntries([]);
        setNote(reasonText(j?.reason));
      }
    } catch {
      setEntries([]);
      setNote('登録済みの数値を取得できませんでした。');
    }
  }

  // 前回開いていた種類（月次／講習期）で開く。
  useEffect(() => {
    let k: ReportKind = 'monthly';
    try {
      if (localStorage.getItem(KIND_STORE) === 'season') k = 'season';
    } catch {}
    setKind(k);
    setPeriod(defaultPeriod(k));
    void load(k);
  }, []);

  useEffect(() => {
    if (!studentsKey) return;
    let stale = false;
    const done = (items: Record<string, LatestStudents>) => {
      if (!stale) setStudents({ key: studentsKey, items });
    };
    // 取れなくても報告はできるので、失敗したときは空欄のままにする。
    fetch(`/api/numbers/students?${new URLSearchParams({ dept, period })}`)
      .then((res) => res.json())
      .then((j) => done(j?.ok && j.items ? j.items : {}))
      .catch(() => done({}));
    return () => {
      stale = true;
    };
  }, [studentsKey, dept, period]);

  // 教室・対象月を選んだら、週礼の表の人数を「月末」に、予算を「目標」に入れておく。
  useEffect(() => {
    if (kind !== 'monthly' || (studentsKey && students.key !== studentsKey)) return;
    const place = site ? `${dept}/${site}` : '';
    if (opened.current === `${period}/${place}`) return;
    opened.current = '';
    const want = latest ? studentValues(latest) : {};
    const moved = Boolean(studentsKey && filled.current.place && filled.current.place !== place);
    setValues(nextStudents(values, want, filled.current.auto, moved));
    filled.current = { place, auto: want };
    // values は読むだけ（入力のたびに入れ直さない）
  }, [kind, studentsKey, students, dept, period, site]);

  function switchKind(next: ReportKind) {
    if (busy || next === kind) return;
    filled.current = { place: '', auto: {} };
    opened.current = '';
    setKind(next);
    setPeriod(defaultPeriod(next));
    setValues({});
    setStatus('');
    setEntries([]);
    try {
      localStorage.setItem(KIND_STORE, next);
    } catch {}
    void load(next);
  }

  // 部門を変えたら、その部門に無い校舎の選択は外す（自由入力の部門はそのまま残す）。
  function changeDept(next: string) {
    setDept(next);
    const list = campusesFor(next);
    if (list.length > 0 && !list.includes(site)) setSite('');
  }

  function set(key: string, v: string) {
    setValues((prev) => ({ ...prev, [key]: v }));
  }

  // 項目のうち、学年別の内訳を持つ列（生徒数なら月末と昨年同月）。
  function breakdownColsOf(f: NumberField): BreakdownCol[] {
    return f.cols
      .map((c) => ({ col: c, bf: c.breakdown ? form.fields.find((x) => x.key === c.breakdown) : undefined }))
      .filter((x): x is BreakdownCol => !!x.bf);
  }

  // 内訳を決定：内訳の各値を保存し、合計を元の列へ入れる。
  function saveBreakdown(f: NumberField, cols: BreakdownCol[], draft: NumberValues) {
    setValues((prev) => {
      const next = { ...prev, ...draft };
      for (const { col, bf } of cols) next[cellKey(f, col)] = sumBreakdown(bf, draft);
      return next;
    });
    setBreakdownOf(null);
  }


  // 部門ごとの必須数値のひな形を入れる（すでに書いてあれば末尾に足す）。
  function insertTemplate(key: string, template: string) {
    setValues((prev) => {
      const cur = (prev[key] ?? '').trim();
      return { ...prev, [key]: cur ? `${cur}\n${template}` : template };
    });
  }

  // 登録済みの内容を読み込んで、修正のたたき台にする。
  function edit(e: NumberEntry) {
    filled.current = { place: `${e.dept}/${e.campus}`, auto: {} };
    opened.current = `${e.period}/${e.dept}/${e.campus}`;
    setPeriod(e.period);
    setDept(e.dept);
    setSite(e.campus);
    setValues(e.values);
    setStatus('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // 部門を切り替える前に入れた値（その部門に無い項目）は送らない。
  function valuesForDept(): NumberValues {
    const out: NumberValues = {};
    for (const f of fieldsFor(form, dept)) for (const c of f.cols) {
      const k = cellKey(f, c);
      if (values[k]) out[k] = values[k];
    }
    return out;
  }

  async function submit() {
    const target = site.trim();
    if (!target) {
      setStatus(`${unitLabel(dept)}を選んでください。`);
      return;
    }
    setBusy(true);
    setStatus('送信中…');
    try {
      const res = await fetch('/api/numbers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, period, dept, campus: target, values: valuesForDept() }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j?.ok) {
        setStatus(
          `${period}／${dept}／${target} の数値を登録しました。会議AIの「${CHAT_MODE_LABEL[kind]}」から使えます。`,
        );
        void load(kind);
      } else {
        setStatus(`登録に失敗しました。${reasonText(j?.reason)}`);
      }
    } catch {
      setStatus('通信エラーが発生しました。');
    } finally {
      setBusy(false);
    }
  }

  const options = periodOptions(kind);
  if (!options.includes(period)) options.unshift(period);

  return (
    <div className="numbers">
      <div className="page-head">
        <h1>数値報告</h1>
        <p>
          {campus}／{name} さん。数値を校舎（管理部門はグループ）ごとに登録します。通常期は毎月の「月次」、講習会（春期・夏期・冬期）の
          あとは「講習期」を選んでください。ここで登録した数値を、会議AIの「月次報告」「講習の結果報告」が
          そのまま使います（会議AIでは数値を聞かれません）。
        </p>
        <div className="mode-switch" role="tablist" aria-label="報告の種類">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={k === kind}
              className={`mode-btn ${k === kind ? 'active' : ''}`}
              onClick={() => switchKind(k)}
              disabled={busy}
            >
              {NUMBER_FORMS[k].label}
            </button>
          ))}
        </div>
      </div>

      <div className="numbers-body">
        <div className="numbers-form">
          <div className="num-selects">
            <label>
              <span>{form.periodLabel}</span>
              <select value={period} onChange={(e) => setPeriod(e.target.value)}>
                {options.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </label>
            <label>
              <span>部門</span>
              <select value={dept} onChange={(e) => changeDept(e.target.value)}>
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </label>
            <label>
              <span>{unitLabel(dept)}</span>
              {campusesFor(dept).length > 0 ? (
                <select value={site} onChange={(e) => setSite(e.target.value)}>
                  <option value="">選択してください</option>
                  {campusesFor(dept).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={site}
                  onChange={(e) => setSite(e.target.value)}
                  placeholder={`${unitLabel(dept)}名を入力`}
                />
              )}
            </label>
          </div>

          <ol className="num-fields">
            {fieldsFor(form, dept).filter((f) => !f.hidden).map((f) => {
              // 部門ごとに必ず入れてもらう数値の案内（月次の「イベント等」欄）。
              const guide = kind === 'monthly' && f.key === 'events' ? EVENT_GUIDES[dept] : undefined;
              return (
                <li key={f.key}>
                  <div className="num-label">
                    {f.label}
                    {f.note && <small>{f.note}</small>}
                  </div>
                  {guide && (
                    <div className="num-guide">
                      <p>
                        <b>{dept}は、次の数値を必ずこの欄に入力してください：</b>
                        {guide.items}
                      </p>
                      <button type="button" onClick={() => insertTemplate(cellKey(f, f.cols[0]), guide.template)}>
                        ひな形を入れる
                      </button>
                    </div>
                  )}
                  {f.key === 'students' && latest && (
                    <div className="num-guide">
                      {sameStudents(values, studentValues(latest)) ? (
                        <p>
                          {fmtDate(latest.day)}の週礼の表の人数（{latest.total}名）を「月末」に{latest.budget && `、予算（${latest.budget}名）を「目標」に`}入れています。変わっていれば直してください。
                        </p>
                      ) : (
                        <>
                          <p>{fmtDate(latest.day)}の週礼の表では {latest.total}名{latest.budget && `、予算 ${latest.budget}名`}です。</p>
                          <button type="button" onClick={() => setValues((prev) => putStudents(prev, studentValues(latest)))}>
                            この数字を入れる
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  <div className="num-cols">
                    {f.cols.map((c) => {
                      const key = cellKey(f, c);
                      const bf = c.breakdown ? form.fields.find((x) => x.key === c.breakdown) : undefined;
                      return (
                        <label key={c.key} className={f.cols.length === 1 ? 'wide' : ''}>
                          <span>{c.label}{bf ? '（学年別に入力）' : ''}</span>
                          {bf ? (
                            <button
                              type="button"
                              className="num-breakdown-btn"
                              onClick={() => setBreakdownOf(f)}
                            >
                              {values[key] ? `${values[key]} 名` : '学年別に入力'}
                              <small>{values[key] ? '内訳を見る・直す' : ''}</small>
                            </button>
                          ) : f.cols.length === 1 && c.placeholder !== '○名' ? (
                            <textarea
                              rows={c.rows ?? (guide ? 3 : 2)}
                              value={values[key] ?? ''}
                              onChange={(e) => set(key, e.target.value)}
                              placeholder={guide ? guide.template : c.placeholder}
                            />
                          ) : (
                            <input
                              type="text"
                              inputMode={c.placeholder === '○名' ? 'numeric' : 'text'}
                              value={values[key] ?? ''}
                              onChange={(e) => set(key, e.target.value)}
                              placeholder={c.placeholder}
                            />
                          )}
                        </label>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="num-actions">
            <button onClick={submit} disabled={busy}>{busy ? '送信中…' : '登録する'}</button>
            {status && <span className="num-note">{status}</span>}
          </div>
          <p className="num-hint">
            ※ 分からない項目は空欄のままで構いません（会議AIでは「未集計」と表示されます）。
            同じ{form.periodLabel}・同じ{unitLabel(dept)}で送り直すと、最新の内容が使われます。
          </p>
        </div>

        <div className="num-list">
          <h2>登録済みの数値（{campus}／{period}）</h2>
          <p className="num-list-note">
            部門のメンバーが登録した内容です。会議AIはこの数値を使います。
            ほかの{form.periodLabel}は、左の「{form.periodLabel}」を切り替えると表示されます。
          </p>
          {note && <p className="num-empty">{note}</p>}
          {shown.length === 0 ? (
            <p className="num-empty">まだ登録がありません。</p>
          ) : (
            <ul>
              {shown.map((e, i) => (
                <li key={i}>
                  <div className="num-list-head">
                    <b>{e.campus}</b>
                    <span className="num-meta">{e.user}／{fmtDate(e.ts)}</span>
                  </div>
                  <dl className="num-view">
                    {displayRows(form, e.values, e.dept).map((r, j) => (
                      <div key={j} className={r.value === '—' ? 'empty' : ''}>
                        <dt>{r.label}</dt>
                        <dd>{r.value}</dd>
                      </div>
                    ))}
                  </dl>
                  <button className="num-edit" onClick={() => edit(e)}>この内容を読み込んで修正</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {breakdownOf && (() => {
        const cols = breakdownColsOf(breakdownOf);
        if (cols.length === 0) return null;
        return (
          <BreakdownModal
            title={`${breakdownOf.label}の学年別`}
            cols={cols}
            values={values}
            onSave={(draft) => saveBreakdown(breakdownOf, cols, draft)}
            onClose={() => setBreakdownOf(null)}
          />
        );
      })()}
    </div>
  );
}
