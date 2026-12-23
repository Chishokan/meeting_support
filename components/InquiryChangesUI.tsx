'use client';

// 問合せ管理の「変更の申請」（/inquiry-board/henkou）。
// HP から届いた申込の、キャンセル・回数計算・テキスト代などを小中等部が申請し、経理（管理部門）が経理の画面で処理する。
//   - 一覧は「差し戻し」をいちばん上に出す（直して出し直すか、取り下げるまで残る）
//   - 申請は、申込を選ぶ → 種類を選ぶ → 内容を書く、の順。もとの申込の内容は書き換えない
//   - 入力の誤りは、その欄の下に出して、最初の欄へ移る

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BILLINGS, CAMPUS_TO, CHANGE_KINDS, KIND_HINT, billingText, calcByDays, detailText, isOpenStatus, parseNum, validateChange, yen,
  type ApplicationRow, type ChangeAction, type ChangeErrors, type ChangeKind, type InquiryChange,
} from '@/lib/inquiry/changes';
import { shortAppliedAt } from '@/lib/inquiry/entries';
import { changeReasonText } from '@/lib/inquiry/changeReason';

type ListRes =
  | { ok: true; changes: InquiryChange[]; applications: ApplicationRow[]; today: string }
  | { ok: false; reason: string; code?: string; message?: string };
type SaveRes = { ok?: boolean; reason?: string; code?: string; message?: string; item?: InquiryChange; errors?: ChangeErrors };

const STATUS_CLS: Record<string, string> = { 申請中: 'wait', 差し戻し: 'back', 処理済み: 'done', 取り下げ: 'skip' };
const STATUS_ORDER: Record<string, number> = { 差し戻し: 0, 申請中: 1, 処理済み: 2, 取り下げ: 3 };
const FILTERS = [
  { key: '差し戻し', hint: '内容を直して出し直す' },
  { key: '申請中', hint: '経理の処理を待っている' },
  { key: '処理済み', hint: '経理が処理した' },
] as const;
const squash = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toLowerCase();
const day = (iso: string) => (iso ? new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric' }).format(new Date(iso)) : '');

export function ChangeStatusBadge({ status }: { status: string }) {
  return <span className={`hk-badge st-${STATUS_CLS[status] ?? 'skip'}`}>{status}</span>;
}

type Open = { mode: 'pick' } | { mode: 'new'; entryId: string } | { mode: 'edit'; id: string } | null;

export default function InquiryChangesUI({ inquiryId }: { inquiryId: string }) {
  const [changes, setChanges] = useState<InquiryChange[]>([]);
  const [apps, setApps] = useState<ApplicationRow[]>([]);
  const [today, setToday] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Open>(null);
  const linked = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const j = (await (await fetch('/api/inquiry-board/changes', { cache: 'no-store' })).json()) as ListRes;
      if (!j.ok) { setError(changeReasonText(j)); return; }
      setError('');
      setChanges(j.changes);
      setApps(j.applications);
      setToday(j.today);
      // 台帳の「申込の変更を申請する」から来たとき：その生徒の申込が1件ならすぐ申請の入力、複数なら選ぶところから
      if (inquiryId && !linked.current) {
        linked.current = true;
        const mine = j.applications.filter((a) => a.inquiryId === inquiryId);
        const cur = mine.length === 1 ? j.changes.find((c) => c.entryId === mine[0].entryId && isOpenStatus(c.status)) : undefined;
        setOpen(cur ? { mode: 'edit', id: cur.id } : mine.length === 1 ? { mode: 'new', entryId: mine[0].entryId } : { mode: 'pick' });
      }
    } catch {
      setError('読み込めませんでした。通信の状態を確かめて、「更新」を押してください。');
    } finally {
      setLoading(false);
    }
  }, [inquiryId]);
  useEffect(() => { void load(); }, [load]);

  // 絞り込みは URL に持つ（再読み込みしても、リンクを送っても同じ一覧になる）
  useEffect(() => { setStatus(new URLSearchParams(window.location.search).get('status') ?? ''); }, []);
  function filterBy(s: string) {
    setStatus(s);
    const u = new URL(window.location.href);
    if (s) u.searchParams.set('status', s); else u.searchParams.delete('status');
    window.history.replaceState(null, '', u);
  }

  const appOf = useMemo(() => new Map(apps.map((a) => [a.entryId, a])), [apps]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const x of changes) c[x.status] = (c[x.status] ?? 0) + 1;
    return c;
  }, [changes]);
  const shown = useMemo(() => {
    const q = squash(query);
    return changes
      .filter((c) => (status ? c.status === status : true))
      .filter((c) => {
        const a = appOf.get(c.entryId);
        return !q || squash([a?.studentName, a?.kana, a?.campus, a?.courseName, a?.course, c.kind, c.reason, c.requestedBy].join('')).includes(q);
      })
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || (a.requestedAt < b.requestedAt ? 1 : -1));
  }, [changes, status, query, appOf]);

  const editing = open?.mode === 'edit' ? changes.find((c) => c.id === open.id) : undefined;
  const target = open?.mode === 'new' ? appOf.get(open.entryId) : editing ? appOf.get(editing.entryId) : undefined;
  const putChange = (item: InquiryChange) => setChanges((prev) => [item, ...prev.filter((c) => c.id !== item.id)]);

  return (
    <div className="ib hk">
      {error && <p className="ib-note ib-note-err" role="alert">{error}</p>}
      <p className={message ? 'ib-note' : 'hk-live'} role="status" aria-live="polite">{message}</p>

      <div className="hk-top">
        <p className="hk-lead">HP から届いた申込の変更を経理に申請します。Grow で申し込んだ内部生の分は、今までどおりスプレッドシートに入力してください。</p>
        <button type="button" className="ib-primary" disabled={!!error || loading} onClick={() => { setMessage(''); setOpen({ mode: 'pick' }); }}>変更を申請する</button>
      </div>

      <div className="ib-summary">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" aria-pressed={status === f.key} title={f.hint}
            className={`ib-sum ${f.key === '差し戻し' ? 'danger' : f.key === '申請中' ? 'warn' : ''} ${status === f.key ? 'active' : ''}`}
            onClick={() => filterBy(status === f.key ? '' : f.key)}>
            <b>{counts[f.key] ?? 0}</b><span>{f.key}</span>
          </button>
        ))}
      </div>

      <div className="ib-toolbar">
        <input className="ib-search" type="search" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="氏名・校舎・講座・理由で検索" aria-label="氏名・校舎・講座・理由で検索" />
        <button type="button" className="ib-ghost" onClick={() => { setMessage(''); void load(); }} disabled={loading}>{loading ? '読込中…' : '更新'}</button>
      </div>
      <div className="ib-list-head"><span>{shown.length}件{status && `（${status}）`}</span></div>

      <div className="ib-table-wrap">
        <table className="ib-table hk-table">
          <thead>
            <tr>
              <th scope="col">状態</th><th scope="col">申し出日</th><th scope="col">生徒</th><th scope="col">申込</th>
              <th scope="col">申請の内容</th><th scope="col" className="num">変更後の請求</th><th scope="col">申請者</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => {
              const a = appOf.get(c.entryId);
              return (
                <tr key={c.id} className={open?.mode === 'edit' && open.id === c.id ? 'current' : ''}>
                  <td><ChangeStatusBadge status={c.status} />{c.handledBy && <small className="kr-sub">{day(c.handledAt)} {c.handledBy}</small>}</td>
                  <td>{shortAppliedAt(c.offeredOn)}</td>
                  <td>
                    <button type="button" className="kr-name" onClick={() => { setMessage(''); setOpen({ mode: 'edit', id: c.id }); }}>
                      {a?.studentName || '（台帳の行が見つかりません）'}
                    </button>
                    <small className="kr-sub">{[a?.grade, a?.campus].filter(Boolean).join('・')}</small>
                  </td>
                  <td className="kr-wrap">{a?.courseName}{a?.course && <small className="kr-sub">{a.course}</small>}</td>
                  <td className="kr-wrap">
                    <b>{c.kind}</b>{detailText(c) && `　${detailText(c)}`}
                    <small className="kr-sub hk-reason">{c.reason}</small>
                    {c.status === '差し戻し' && <small className="hk-back">経理から：{c.keiriComment}</small>}
                  </td>
                  <td className="num">{c.amount == null ? '変更なし' : c.billing === '請求なし' ? '請求なし' : yen(c.amount)}</td>
                  <td>{c.requestedBy}<small className="kr-sub">{day(c.requestedAt)}</small></td>
                </tr>
              );
            })}
            {!shown.length && !loading && !error && (
              <tr><td colSpan={7} className="ib-empty">
                {changes.length ? '条件に合う申請はありません。絞り込みや検索を変えてください。' : '申請はまだありません。右上の「変更を申請する」から始めてください。'}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>

      {open && (open.mode === 'pick' || target || editing) && (
        <ChangePanel
          key={open.mode === 'edit' ? open.id : open.mode === 'new' ? open.entryId : 'pick'}
          app={target}
          change={editing}
          apps={apps}
          changes={changes}
          inquiryId={open.mode === 'pick' ? inquiryId : ''}
          today={today}
          onPick={(a) => {
            const cur = changes.find((c) => c.entryId === a.entryId && isOpenStatus(c.status));
            setOpen(cur ? { mode: 'edit', id: cur.id } : { mode: 'new', entryId: a.entryId });
          }}
          onBack={open.mode === 'new' ? () => setOpen({ mode: 'pick' }) : undefined}
          onClose={() => setOpen(null)}
          onSaved={(item, text) => { putChange(item); setMessage(text); setOpen(null); }}
          onLatest={putChange}
        />
      )}
    </div>
  );
}

type Form = {
  kind: ChangeKind | ''; offeredOn: string; billing: string; amount: string; campusTo: string; reason: string;
  price: string; material: string; test: string; days: string; attend: string;
};
const str = (n: number | null | undefined) => (n == null ? '' : String(n));
function formOf(c: InquiryChange | undefined, today: string): Form {
  return {
    kind: c?.kind ?? '', offeredOn: c?.offeredOn ?? today, billing: c?.billing ?? '', campusTo: c?.campusTo ?? '', reason: c?.reason ?? '',
    // 回数計算で計算どおりのときは空にしておく（日数を直したら金額も変わるように）
    amount: c?.calc && c.calc.auto === c.amount ? '' : c?.billing === '請求なし' ? '' : str(c?.amount),
    price: str(c?.calc?.price), material: str(c?.calc?.material || null), test: str(c?.calc?.test || null), days: str(c?.calc?.days), attend: str(c?.calc?.attend),
  };
}

function ChangePanel({ app, change, apps, changes, inquiryId, today, onPick, onBack, onClose, onSaved, onLatest }: {
  app?: ApplicationRow; change?: InquiryChange; apps: ApplicationRow[]; changes: InquiryChange[]; inquiryId: string; today: string;
  onPick: (a: ApplicationRow) => void; onBack?: () => void; onClose: () => void;
  onSaved: (item: InquiryChange, text: string) => void; onLatest: (item: InquiryChange) => void;
}) {
  const first = useMemo(() => formOf(change, today), [change, today]);
  const [f, setF] = useState<Form>(first);
  const [errors, setErrors] = useState<ChangeErrors>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLHeadingElement>(null);
  const picking = !app && !change;
  const readOnly = !!change && !isOpenStatus(change.status);
  const dirty = !readOnly && !picking && JSON.stringify(f) !== JSON.stringify(first);

  const close = () => { if (!busy && (!dirty || window.confirm('入力した内容は保存されていません。閉じますか？'))) onClose(); };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    headRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const set = (k: keyof Form, v: string) => {
    setF((p) => ({ ...p, [k]: v }));
    setErrors((p) => ({ ...p, [k]: undefined }));
  };

  const calc = useMemo(() => {
    const n = (v: string) => parseNum(v) ?? 0;
    return f.kind === '回数計算' ? calcByDays({ price: n(f.price), material: n(f.material), test: n(f.test), days: n(f.days), attend: n(f.attend) }) : null;
  }, [f]);

  async function send(method: 'POST' | 'PUT', body: Record<string, unknown>, doneText: string) {
    setBusy(true);
    setFailure('');
    try {
      const res = await fetch('/api/inquiry-board/changes', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = (await res.json().catch(() => ({}))) as SaveRes;
      if (j.ok && j.item) { onSaved(j.item, doneText); return; }
      if (j.errors) showErrors(j.errors);
      else setFailure(changeReasonText(j));
      if (j.reason === 'conflict' && j.item) onLatest(j.item);
    } catch {
      setFailure('送れませんでした。入力した内容は残っています。通信の状態を確かめて、もう一度押してください。');
    } finally {
      setBusy(false);
    }
  }

  function showErrors(e: ChangeErrors) {
    setErrors(e);
    // 描き直したあとで、最初の誤りの欄へ移る
    setTimeout(() => bodyRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"] button, [data-invalid="true"] input')?.focus(), 0);
  }

  function submit() {
    const body = {
      kind: f.kind, offeredOn: f.offeredOn, billing: f.billing, amount: f.amount, campusTo: f.campusTo, reason: f.reason,
      calc: { price: f.price, material: f.material, test: f.test, days: f.days, attend: f.attend },
    };
    const v = validateChange(body, today);
    if (!v.ok) { showErrors(v.errors); return; }
    const who = `${app?.studentName || ''}さんの${f.kind}`;
    if (change) void send('PUT', { ...body, id: change.id, version: change.version, action: 'edit' satisfies ChangeAction }, `${who}を申請し直しました。`);
    else void send('POST', { ...body, entryId: app!.entryId }, `${who}を申請しました。経理の画面に出ています。`);
  }

  const field = (k: keyof ChangeErrors, label: ReactNode, input: (p: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => ReactNode, hint?: ReactNode) => (
    <div className="hk-field">
      <label htmlFor={`hk-${k}`}>{label}</label>
      {input({ id: `hk-${k}`, 'aria-invalid': !!errors[k], 'aria-describedby': errors[k] ? `hk-${k}-err` : undefined })}
      {errors[k] ? <p className="hk-err" id={`hk-${k}-err`}>{errors[k]}</p> : hint && <p className="kr-hint">{hint}</p>}
    </div>
  );
  const money = (k: 'price' | 'material' | 'test' | 'amount', label: ReactNode, placeholder: string, hint?: ReactNode) =>
    field(k, label, (p) => (
      <span className="hk-unit"><input {...p} name={k} inputMode="numeric" autoComplete="off" value={f[k]} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} /><i>円</i></span>
    ), hint);
  const days = (k: 'days' | 'attend', label: string, placeholder: string) =>
    field(k, label, (p) => (
      <span className="hk-unit"><input {...p} name={k} inputMode="numeric" autoComplete="off" value={f[k]} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} /><i>日</i></span>
    ));

  return (
    <aside className="kr-panel hk-panel" aria-label="変更の申請">
      <header className="kr-panel-head">
        <div>
          <div className="kr-sub">{picking ? '変更の申請' : `${app?.courseName ?? ''}${app ? `／${shortAppliedAt(app.appliedAt)} 申込` : ''}`}</div>
          <h2 ref={headRef} tabIndex={-1}>
            {picking ? 'どの申込を変更しますか' : app?.studentName || '（氏名なし）'}{' '}
            {app && <small>{[app.grade, app.campus].filter(Boolean).join('・')}</small>}
          </h2>
        </div>
        <button type="button" className="ib-ghost" onClick={close} disabled={busy}>閉じる</button>
      </header>
      <div className="kr-panel-body" ref={bodyRef}>
        {picking ? <Picker apps={apps} changes={changes} inquiryId={inquiryId} onPick={onPick} /> : (
          <>
            {app?.course && <p className="hk-course"><span>申込講座</span>{app.course}</p>}
            {change?.status === '差し戻し' && (
              <div className="hk-backbox" role="note">
                <b>経理から差し戻されています</b>（{day(change.handledAt)} {change.handledBy}）
                <p>{change.keiriComment}</p>
              </div>
            )}
            {app?.billed && !readOnly && <p className="ib-note">この申込は請求済みです。返金が要るときは、返金の手続きを今までどおり別に行ってください。</p>}

            {readOnly && change ? (
              <ChangeSummary change={change} />
            ) : (
              <form id="hk-form" className="hk-form" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
                <fieldset data-invalid={!!errors.kind}>
                  <legend>何を変更しますか</legend>
                  <div className="hk-kinds">
                    {CHANGE_KINDS.map((k) => (
                      <label key={k} className={f.kind === k ? 'on' : ''}>
                        <input type="radio" name="kind" value={k} checked={f.kind === k}
                          onChange={() => { setF((p) => ({ ...p, kind: k, amount: '' })); setErrors({}); }} />
                        <span><b>{k}</b><small>{KIND_HINT[k]}</small></span>
                      </label>
                    ))}
                  </div>
                  {errors.kind && <p className="hk-err">{errors.kind}</p>}
                </fieldset>

                {f.kind && (
                  <>
                    {f.kind === 'キャンセル' && (
                      <fieldset data-invalid={!!errors.billing}>
                        <legend>請求</legend>
                        <div className="hk-pair">
                          {BILLINGS.map((b) => (
                            <label key={b} className={f.billing === b ? 'on' : ''}>
                              <input type="radio" name="billing" value={b} checked={f.billing === b} onChange={() => set('billing', b)} /><span><b>{b}</b></span>
                            </label>
                          ))}
                        </div>
                        {errors.billing && <p className="hk-err">{errors.billing}</p>}
                      </fieldset>
                    )}
                    {f.kind === 'キャンセル' && f.billing === '一部だけ請求' && money('amount', '請求する金額（税込）', '例 1650', '教材費だけのときは、教材費の税込の金額')}

                    {f.kind === '回数計算' && (
                      <fieldset>
                        <legend>回数計算</legend>
                        <div className="hk-grid">
                          {money('price', '通常の料金（税込）', '例 25300')}
                          {money('material', <>教材費（税込）<small>なければ空欄</small></>, '例 1650')}
                          {money('test', <>テスト代（税込）<small>料金に含むとき</small></>, '例 3850')}
                          <span className="hk-gap" />
                          {days('days', '全部の日数（テストの日を除く）', '例 7')}
                          {days('attend', '参加する日数', '例 2')}
                        </div>
                        <output className={`hk-calc ${calc ? '' : 'empty'}`} aria-live="polite">
                          {calc ? <><b>{yen(calc.amount)}</b><small>{calc.formula}</small></> : '料金と日数を入れると、請求額をここに出します。'}
                        </output>
                        {money('amount', <>請求額を直す<small>計算どおりなら空欄</small></>, calc ? `計算 ${calc.amount}` : '')}
                      </fieldset>
                    )}

                    {f.kind === '他校舎受講' && field('campusTo', '受ける校舎', (p) => (
                      <select {...p} name="campusTo" value={f.campusTo} onChange={(e) => set('campusTo', e.target.value)}>
                        <option value="">選んでください</option>
                        {CAMPUS_TO.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    ))}
                    {f.kind === '金額の変更' && money('amount', '変更後の請求額（税込）', '例 3300', '請求しないときは0')}
                    {(f.kind === '他校舎受講' || f.kind === '締切後の申込') && money('amount', <>変更後の請求額（税込）<small>変わらなければ空欄</small></>, '')}

                    {field('offeredOn', '申し出日（保護者から連絡があった日）', (p) => (
                      <input {...p} type="date" name="offeredOn" max={today} value={f.offeredOn} onChange={(e) => set('offeredOn', e.target.value)} />
                    ))}
                    {field('reason', '理由', (p) => (
                      <textarea {...p} name="reason" rows={3} value={f.reason} onChange={(e) => set('reason', e.target.value)}
                        placeholder={f.kind === '金額の変更' ? '例：5教科テキストのうち3教科だけ購入…' : '例：帰省で後半に参加できないため…'} />
                    ), 'お金の計算に要ることだけを書いてください。病気や家庭の事情の詳しい内容は書かないでください。')}
                  </>
                )}
              </form>
            )}

            {failure && <p className="ib-note ib-note-err" role="alert">{failure}</p>}
            {!readOnly && (
              <div className="kr-actions hk-actions">
                {change && !withdrawing && <button type="button" className="hk-danger" disabled={busy} onClick={() => setWithdrawing(true)}>申請を取り下げる</button>}
                {onBack && <button type="button" className="ib-ghost" disabled={busy} onClick={() => { if (!dirty || window.confirm('入力した内容は保存されていません。申込を選び直しますか？')) onBack(); }}>申込を選び直す</button>}
                <button type="submit" form="hk-form" className="ib-primary" disabled={busy}>
                  {busy ? '送信中…' : change ? '内容を直して申請する' : '経理に申請する'}
                </button>
              </div>
            )}
            {withdrawing && change && (
              <div className="hk-confirm" role="alertdialog" aria-label="申請の取り下げの確認">
                <p>この申請を取り下げますか？もとの申込のまま請求されます。取り下げたあとは戻せません（もう一度申請はできます）。</p>
                <div className="kr-actions">
                  <button type="button" className="ib-ghost" autoFocus disabled={busy} onClick={() => setWithdrawing(false)}>取り下げない</button>
                  <button type="button" className="hk-danger solid" disabled={busy}
                    onClick={() => void send('PUT', { id: change.id, version: change.version, action: 'withdraw' satisfies ChangeAction }, '申請を取り下げました。')}>取り下げる</button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

/** 申込を選ぶ。氏名などで探し、申請中の申込はその申請を開く。 */
function Picker({ apps, changes, inquiryId, onPick }: { apps: ApplicationRow[]; changes: InquiryChange[]; inquiryId: string; onPick: (a: ApplicationRow) => void }) {
  const [q, setQ] = useState('');
  const [mine, setMine] = useState(!!inquiryId);
  const openIds = useMemo(() => new Set(changes.filter((c) => isOpenStatus(c.status)).map((c) => c.entryId)), [changes]);
  const hits = useMemo(() => {
    const k = squash(q);
    return apps.filter((a) => (!mine || a.inquiryId === inquiryId) && (!k || squash([a.studentName, a.kana, a.campus, a.courseName, a.course].join('')).includes(k)));
  }, [apps, q, mine, inquiryId]);
  const LIMIT = 30;
  return (
    <>
      <input className="ib-search hk-pick-q" type="search" autoComplete="off" value={q} onChange={(e) => { setQ(e.target.value); setMine(false); }}
        placeholder="生徒の氏名・ふりがな・講座で探す" aria-label="生徒の氏名・ふりがな・講座で探す" />
      {hits.length > 0 ? (
        <ul className="hk-pick">
          {hits.slice(0, LIMIT).map((a) => (
            <li key={a.entryId}>
              <button type="button" onClick={() => onPick(a)}>
                <span><b>{a.studentName || '（氏名なし）'}</b> <small>{[a.grade, a.campus].filter(Boolean).join('・')}</small>
                  {openIds.has(a.entryId) && <em>申請あり</em>}</span>
                <small>{shortAppliedAt(a.appliedAt)}　{a.courseName}{a.course && `（${a.course}）`}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ib-empty">{mine ? 'この生徒の HP からの申込はありません。' : '当てはまる申込はありません。HP のフォームから届いた申込だけが出ます。'}</p>
      )}
      {mine && <button type="button" className="ib-link" onClick={() => setMine(false)}>すべての申込から探す</button>}
      {hits.length > LIMIT && <p className="kr-hint">新しい{LIMIT}件を出しています。氏名で探してください（全{hits.length}件）。</p>}
    </>
  );
}

/** 申請の中身（読むだけ）。経理の詳細でも使う。 */
export function ChangeSummary({ change: c }: { change: InquiryChange }) {
  const calc = c.calc && calcByDays(c.calc);
  const rows: [string, ReactNode][] = [
    ['状態', <ChangeStatusBadge key="s" status={c.status} />],
    ['種類', [c.kind, detailText(c)].filter(Boolean).join('　')],
    ['変更後の請求', <b key="b">{billingText(c)}</b>],
    ['計算', c.calc && calc ? <>{calc.formula}＝{yen(calc.amount)}{c.amount !== c.calc.auto && <strong className="hk-diff">申請の金額は計算と違います</strong>}</> : ''],
    ['申し出日', shortAppliedAt(c.offeredOn)],
    ['理由', c.reason],
    ['申請', `${day(c.requestedAt)} ${c.requestedBy}`],
    [c.status === '差し戻し' ? '経理から' : '前回の差し戻し', c.keiriComment],
    ['処理', c.handledBy && c.status !== '差し戻し' ? `${day(c.handledAt)} ${c.handledBy}` : ''],
  ];
  return <dl className="kr-dl">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
