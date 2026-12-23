'use client';

// 問合せ管理の経理画面（/inquiry-board/keiri）。CRM の「請求管理」の置き換え。
// HP の申込フォームから来た申込を新しい順に一覧にし、grow へ入力したかを「経理状況」で持つ。
// 経理状況の切り替えは、押した時点で表示を変えてから保存する（保存に失敗したら元に戻して知らせる）。
// ここから書けるのは経理状況・経理メモ・決済方法・支払日だけ（API も同じ決まり）。
// 氏名・連絡先の修正は台帳（教室の画面）で行う。

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KEIRI_STATUSES, PAY_METHODS, courseOf, keiriCsv, mergeSavedEntry, monthOfEntry, noteItems, optimisticRow, shortAppliedAt,
  type InquiryEntry, type KeiriEdit, type KeiriRow,
} from '@/lib/inquiry/entries';
import { changeByEntry, makesSkip, type ChangeAction, type InquiryChange } from '@/lib/inquiry/changes';
import { changeReasonText } from '@/lib/inquiry/changeReason';
import { ChangeSummary } from '@/components/InquiryChangesUI';

type ListRes =
  | { ok: true; rows: KeiriRow[]; fetchedAt: string; backend: 'sheet' | 'local'; today: string }
  | { ok: false; reason: string; rows?: KeiriRow[] };

type BackfillRes =
  | { ok: true; applied: boolean; count: number; skipped?: number; byMonth: Record<string, number>; byForm: Record<string, number> }
  | { ok: false; reason: string };

const REASON_TEXT: Record<string, string> = {
  not_configured: 'スプレッドシート連携（APPS_SCRIPT_URL）が未設定です。',
  db_open_failed: '台帳スプレッドシートを開けませんでした。Apps Script の INQUIRY_DB_ID と権限を確認してください。',
  upstream_error: '申込の読み込みに失敗しました。',
  network_error: '台帳に接続できませんでした。',
  forbidden: '経理画面は管理部門（総務・人事・支援・管理）のみ利用できます。',
  unauthorized: 'ログインし直してください。',
  not_found: 'その申込は見つかりませんでした。',
  invalid: '入力内容を確認してください。',
  conflict: '他の人が先に同じ項目を変更していたため、保存できませんでした。最新の内容に戻しています。',
  entries_not_supported:
    'Apps Script がまだ申込履歴に対応していません。apps_script/Code.gs を Apps Script に貼り替えて、新しいバージョンでデプロイしてください（README「経理画面」）。',
};

// 保存に失敗したときの文言（読み込みの文言と分ける）
const SAVE_REASON_TEXT: Record<string, string> = {
  ...REASON_TEXT,
  upstream_error: '保存できませんでした。表示を元に戻しました。もう一度お試しください。',
  network_error: '保存できませんでした。表示を元に戻しました。通信の状態を確認してください。',
  db_open_failed: '保存できませんでした（台帳スプレッドシートを開けません）。表示を元に戻しました。',
};

type Level = 'all' | 'elementary' | 'junior';
const LEVELS: { key: Level; label: string }[] = [
  { key: 'all', label: 'すべて' },
  { key: 'elementary', label: '小学生' },
  { key: 'junior', label: '中学生' },
];

const STATUS_CLS: Record<string, string> = { 未請求: 'todo', 請求済み: 'done', 請求不要: 'skip', 差し戻し: 'back' };

const editOf = (r: KeiriRow): KeiriEdit => ({ keiriStatus: r.keiriStatus, keiriMemo: r.keiriMemo, payMethod: r.payMethod, paidDate: r.paidDate });
const ymLabel = (ym: string) => `${Number(ym.slice(0, 4))}年${Number(ym.slice(5, 7))}月`;

function prevMonthFirst(today: string): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  return `${py}-${String(pm).padStart(2, '0')}-01`;
}

export default function InquiryKeiriUI({ name }: { name: string }) {
  const [rows, setRows] = useState<KeiriRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [reason, setReason] = useState('');
  const [fetchedAt, setFetchedAt] = useState('');
  const [backend, setBackend] = useState<'sheet' | 'local' | ''>('');
  const [today, setToday] = useState('');
  const [level, setLevel] = useState<Level>('all');
  const [month, setMonth] = useState(''); // ''＝すべての月（既定）。月は絞り込みの1つ
  const [status, setStatus] = useState('');
  const [campus, setCampus] = useState('');
  const [form, setForm] = useState('');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState('');
  const [message, setMessage] = useState('');
  const [messageErr, setMessageErr] = useState(false);
  const [changes, setChanges] = useState<InquiryChange[]>([]);  // 小中等部からの「変更の申請」
  const [changeNote, setChangeNote] = useState('');             // 申請を読めなかったとき（申込の一覧はそのまま使える）
  const [onlyChange, setOnlyChange] = useState(false);
  const [savingIds, setSavingIds] = useState<string[]>([]); // 保存の応答を待っている申込（複数を同時に保存できる）

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/inquiry-board/keiri', { cache: 'no-store' });
      const j = (await res.json().catch(() => null)) as ListRes | null;
      if (!j || !j.ok) {
        setReason(j && !j.ok ? j.reason : 'upstream_error');
        setRows([]);
      } else {
        setReason('');
        setRows(j.rows);
        setFetchedAt(j.fetchedAt);
        setBackend(j.backend);
        setToday(j.today);
      }
    } catch {
      setReason('network_error');
    } finally {
      setLoading(false);
    }
  }, []);

  // 申請は別に読む（読めなくても、申込の一覧と経理状況の保存は止めない）
  const loadChanges = useCallback(async () => {
    try {
      const j = await (await fetch('/api/inquiry-board/changes?only=changes', { cache: 'no-store' })).json();
      if (j.ok) { setChanges(j.changes); setChangeNote(''); } else setChangeNote(changeReasonText(j));
    } catch { setChangeNote('通信の状態を確かめて、「更新」を押してください。'); }
  }, []);

  useEffect(() => { void load(); void loadChanges(); }, [load, loadChanges]);
  const changeOf = useMemo(() => changeByEntry(changes), [changes]);

  const months = useMemo(() => {
    const set = new Set<string>();
    if (today) set.add(today.slice(0, 7));
    for (const r of rows) { const ym = monthOfEntry(r.appliedAt); if (ym) set.add(ym); }
    return [...set].sort().reverse();
  }, [rows, today]);
  const campuses = useMemo(() => [...new Set(rows.map((r) => r.campus).filter(Boolean))].sort(), [rows]);
  const forms = useMemo(() => [...new Set(rows.map((r) => r.courseName).filter(Boolean))].sort(), [rows]);

  // 期間・学年の区分まで絞った行（件数カードはここから数える）
  const scoped = useMemo(() => rows.filter((r) => {
    if (month && monthOfEntry(r.appliedAt) !== month) return false;
    if (level !== 'all' && r.level !== level) return false;
    return true;
  }), [rows, month, level]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { 未請求: 0, 差し戻し: 0, 請求済み: 0, 請求不要: 0 };
    for (const r of scoped) c[r.keiriStatus] = (c[r.keiriStatus] ?? 0) + 1;
    return c;
  }, [scoped]);

  const waiting = useMemo(() => scoped.filter((r) => changeOf.get(r.id)?.status === '申請中').length, [scoped, changeOf]);

  const shown = useMemo(() => {
    const q = query.trim().replace(/[\s　]/g, '');
    const list = scoped.filter((r) => {
      if (onlyChange && changeOf.get(r.id)?.status !== '申請中') return false;
      if (status && r.keiriStatus !== status) return false;
      if (campus && r.campus !== campus) return false;
      if (form && r.courseName !== form) return false;
      if (q) {
        const hay = [r.studentName, r.kana, r.guardianName, r.guardianKana, r.phone, r.school, courseOf(r)].join('').replace(/[\s　]/g, '');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    // 常に申込日の新しい順（経理状況では並べ替えない。切り替えても行が動かない）
    return list.sort((a, b) => (a.appliedAt < b.appliedAt ? 1 : a.appliedAt > b.appliedAt ? -1 : 0));
  }, [scoped, status, campus, form, query, onlyChange, changeOf]);

  const levelCounts = useMemo(() => {
    const inMonth = rows.filter((r) => !month || monthOfEntry(r.appliedAt) === month);
    return {
      all: inMonth.length,
      elementary: inMonth.filter((r) => r.level === 'elementary').length,
      junior: inMonth.filter((r) => r.level === 'junior').length,
    };
  }, [rows, month]);

  const open = rows.find((r) => r.id === openId) ?? null;

  const note = (text: string, err = false) => { setMessage(text); setMessageErr(err); };

  /**
   * 保存。押した時点で表示を変え（応答を待たない）、失敗したら元に戻して知らせる。成功したら true。
   * 保存中の行は続けて変えられない（先の保存が届く前に次を送ると、衝突と判定されるため）。
   */
  async function save(row: KeiriRow, next: KeiriEdit): Promise<boolean> {
    const who = row.studentName ? `${row.studentName}さんの申込：` : '';
    const put = (id: string, to: KeiriRow | ((r: KeiriRow) => KeiriRow)) =>
      setRows((prev) => prev.map((r) => (r.id === id ? (typeof to === 'function' ? to(r) : to) : r)));
    note('');
    setSavingIds((ids) => [...ids, row.id]);
    put(row.id, (r) => optimisticRow(r, next, name, today));
    try {
      const res = await fetch('/api/inquiry-board/keiri', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, base: editOf(row), ...next }),
      });
      const j = await res.json().catch(() => null) as
        { ok?: boolean; reason?: string; errors?: string[]; row?: KeiriRow | null; entry?: InquiryEntry } | null;
      if (!j?.ok || (!j.row && !j.entry)) {
        // 元に戻す（衝突のときは、サーバが返した最新の行にする）
        put(row.id, j?.row ?? row);
        note(who + (j?.errors?.length ? j.errors.join('／') : SAVE_REASON_TEXT[j?.reason ?? ''] ?? '保存できませんでした。表示を元に戻しました。もう一度お試しください。'), true);
        if (j?.reason === 'not_found' || (j?.reason === 'conflict' && !j.row)) void load();
        return false;
      }
      const { row: savedRow, entry } = j;
      put(row.id, (r) => savedRow ?? (entry ? mergeSavedEntry(r, entry) : r));
      return true;
    } catch {
      put(row.id, row);
      note(`${who}保存できませんでした。表示を元に戻しました。通信の状態を確認してください。`, true);
      return false;
    } finally {
      setSavingIds((ids) => ids.filter((x) => x !== row.id));
    }
  }

  /** 変更の申請を処理する。成功したら ''、失敗したらその理由の文を返す。 */
  async function handleChange(row: KeiriRow, c: InquiryChange, action: ChangeAction, comment = ''): Promise<string> {
    try {
      const res = await fetch('/api/inquiry-board/changes', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: c.id, version: c.version, action, comment }),
      });
      const j = await res.json().catch(() => ({})) as { ok?: boolean; reason?: string; code?: string; message?: string; item?: InquiryChange };
      if (j.item) setChanges((prev) => prev.map((x) => (x.id === c.id ? j.item! : x)));
      if (!j.ok) return changeReasonText(j);
      const who = `${row.studentName || '氏名なし'}さんの${c.kind}の申請を`;
      // 請求なしのキャンセルは、経理状況も「請求不要」にする（まだ請求していないときだけ）
      if (action === 'done' && makesSkip(c, row.keiriStatus)) {
        if (await save(row, { ...editOf(row), keiriStatus: '請求不要' })) note(`${who}処理済みにし、経理状況を「請求不要」にしました。`);
        return '';
      }
      note(who + (action === 'done' ? '処理済みにしました。' : action === 'return' ? '差し戻しました。' : '申請中に戻しました。'));
      return '';
    } catch {
      return '送れませんでした。通信の状態を確かめて、もう一度押してください。';
    }
  }

  function changeStatusInline(row: KeiriRow, v: string) {
    // 差し戻しは経理メモが必須なので、詳細を開いて書いてもらう
    if (v === '差し戻し' && !row.keiriMemo) { setOpenId(row.id); note('差し戻しにするときは、詳細で経理メモを書いてから保存してください。'); return; }
    void save(row, { ...editOf(row), keiriStatus: v });
  }

  function downloadCsv() {
    const blob = new Blob([keiriCsv(shown)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `経理_申込一覧_${month || '全期間'}_${today}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  /** 詳細を閉じて、一覧の次の未請求を開く。 */
  function openNextTodo(afterId: string) {
    const list = shown.filter((r) => r.keiriStatus === '未請求' && r.id !== afterId);
    setOpenId(list[0]?.id ?? '');
  }

  const cards = [
    { key: '未請求', label: '未請求', hint: 'grow への入力がまだ', cls: 'danger' },
    { key: '差し戻し', label: '差し戻し中', hint: '内容を確認中', cls: 'warn' },
    { key: '請求済み', label: '請求済み', hint: 'grow へ入力した', cls: '' },
    { key: '請求不要', label: '請求不要', hint: '請求しない申込', cls: '' },
  ];

  return (
    <div className="ib kr">
      {backend === 'local' && <p className="ib-note ib-note-dev">開発用のローカル保存で動いています（.data/inquiry-entries.json）。</p>}
      {reason && <p className="ib-note ib-note-err">{REASON_TEXT[reason] ?? `読み込みに失敗しました（${reason}）。`}</p>}
      {message && <p className={`ib-note ${messageErr ? 'ib-note-err' : ''}`} role={messageErr ? 'alert' : 'status'}>{message}</p>}
      {changeNote && <p className="ib-note">変更の申請を読めませんでした（申込の一覧は使えます）。{changeNote}</p>}

      <div className="kr-top">
        <div className="ib-tabs" role="tablist" aria-label="学年の区分">
          {LEVELS.map((l) => (
            <button key={l.key} role="tab" aria-selected={level === l.key} className={`ib-tab ${level === l.key ? 'active' : ''}`} onClick={() => setLevel(l.key)}>
              {l.label} <span className="ib-tab-n">{levelCounts[l.key]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="ib-summary">
        {cards.map((c) => (
          <button key={c.key} className={`ib-sum ${c.cls} ${status === c.key ? 'active' : ''}`} onClick={() => setStatus((s) => (s === c.key ? '' : c.key))} title={c.hint}>
            <b>{counts[c.key] ?? 0}</b><span>{c.label}</span>
          </button>
        ))}
        <button className={`ib-sum warn ${onlyChange ? 'active' : ''}`} aria-pressed={onlyChange} onClick={() => setOnlyChange((v) => !v)} title="小中等部からの変更の申請で、まだ処理していないもの">
          <b>{waiting}</b><span>変更の申請</span>
        </button>
      </div>

      <div className="ib-toolbar">
        <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="申込の月で絞り込む">
          <option value="">申込の月：すべて</option>
          {months.map((m) => <option key={m} value={m}>{ymLabel(m)}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="経理状況で絞り込む">
          <option value="">経理状況：すべて</option>
          {KEIRI_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={campus} onChange={(e) => setCampus(e.target.value)} aria-label="校舎で絞り込む">
          <option value="">校舎：すべて</option>
          {campuses.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={form} onChange={(e) => setForm(e.target.value)} aria-label="申込フォームで絞り込む">
          <option value="">申込フォーム：すべて</option>
          {forms.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <input className="ib-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="氏名・保護者・電話・学校で検索" aria-label="氏名・保護者・電話・学校で検索" />
        <button className="ib-ghost" onClick={downloadCsv} disabled={!shown.length}>CSV</button>
        <button className="ib-ghost" onClick={() => { void load(); void loadChanges(); }} disabled={loading}>{loading ? '読込中…' : '更新'}</button>
      </div>

      <div className="ib-list-head">
        <span>{shown.length}件（申込日の新しい順）</span>
        <span>{fetchedAt && `取得 ${fetchedAt}`}</span>
      </div>

      <div className="ib-table-wrap">
        <table className="ib-table kr-table">
          <thead>
            <tr>
              <th scope="col">経理状況</th>
              <th scope="col">申込日</th>
              <th scope="col">生徒氏名</th>
              <th scope="col">学年</th>
              <th scope="col">校舎</th>
              <th scope="col">申込フォーム・希望コース</th>
              <th scope="col">保護者・電話</th>
              <th scope="col">決済</th>
              <th scope="col">経理メモ</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className={`kr-row st-${STATUS_CLS[r.keiriStatus] ?? 'todo'} ${openId === r.id ? 'current' : ''}`}>
                <td>
                  <select
                    className={`kr-status st-${STATUS_CLS[r.keiriStatus] ?? 'todo'}`}
                    value={r.keiriStatus}
                    disabled={savingIds.includes(r.id)}
                    onChange={(e) => changeStatusInline(r, e.target.value)}
                    aria-label={`${r.studentName || '氏名なし'}さんの経理状況`}
                  >
                    {KEIRI_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  {savingIds.includes(r.id)
                    ? <small className="kr-sub kr-saving" role="status">保存中…</small>
                    : r.keiriStatus === '請求済み' && r.growDate && <small className="kr-sub">{shortAppliedAt(r.growDate)} {r.growBy}</small>}
                </td>
                <td className="ib-date">{shortAppliedAt(r.appliedAt)}</td>
                <td>
                  <button type="button" className="kr-name" onClick={() => { note(''); setOpenId(r.id); }}>
                    {r.studentName || (r.found ? '（氏名なし）' : '（台帳の行が見つかりません）')}
                  </button>
                  {r.sibling && <span className="kr-chip" title={`同じ電話番号の別の生徒：${r.siblingNames.join('、')}`}>兄弟</span>}
                  {changeOf.get(r.id)?.status === '申請中' && <span className="kr-chip hk-chip">{changeOf.get(r.id)!.kind}の申請</span>}
                  {r.kana && <small className="kr-sub">{r.kana}</small>}
                </td>
                <td>{r.grade}</td>
                <td>{r.campus}{r.no ? <small className="kr-sub">#{r.no}</small> : null}</td>
                <td className="kr-wrap">{r.courseName || r.kind}{courseOf(r) && <small className="kr-sub">{courseOf(r)}</small>}</td>
                <td>{r.guardianName}{r.phone && <small className="kr-sub">{r.phone}</small>}</td>
                <td>{r.payMethod || '通常'}{r.paidDate && <small className="kr-sub">入金 {shortAppliedAt(r.paidDate)}</small>}</td>
                <td className="kr-wrap">{r.keiriMemo}</td>
              </tr>
            ))}
            {!shown.length && !loading && (
              <tr><td colSpan={9} className="ib-empty">
                {rows.length
                  ? '条件に合う申込はありません。月や絞り込みを変えてください。'
                  : reason ? '申込を表示できません。' : '申込はまだありません。公開より前に届いた申込は、下の「過去の申込を取り込む」から取り込めます。'}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="kr-foot">
        氏名を押すと申込の詳細が開きます。経理状況はこの一覧でそのまま切り替えられます。氏名・連絡先の修正は台帳（教室の画面）で行ってください。
      </p>

      {!reason && today && <Backfill today={today} onDone={() => void load()} />}

      {open && (
        <DetailPanel
          key={open.id}
          row={open}
          change={changeOf.get(open.id)}
          onChangeAction={(c, action, comment) => handleChange(open, c, action, comment)}
          saving={savingIds.includes(open.id)}
          message={message}
          messageErr={messageErr}
          onClose={() => { setOpenId(''); note(''); }}
          onSave={(next, thenNext) => {
            // 保存の応答を待たずに次へ進む（失敗したら一覧の上に知らせ、その行は元の表示に戻る）
            const cur = open;
            if (thenNext) openNextTodo(cur.id); else setOpenId('');
            void save(cur, next);
          }}
          userName={name}
        />
      )}
    </div>
  );
}

function DetailPanel({ row, change, onChangeAction, saving, message, messageErr, onClose, onSave, userName }: {
  row: KeiriRow;
  change?: InquiryChange;
  onChangeAction: (c: InquiryChange, action: ChangeAction, comment?: string) => Promise<string>;
  saving: boolean;
  message: string;
  messageErr: boolean;
  onClose: () => void;
  onSave: (next: KeiriEdit, thenNext: boolean) => void;
  userName: string;
}) {
  const [draft, setDraft] = useState<KeiriEdit>(editOf(row));
  // 申請の処理で経理状況が変わったら、下書きにも反映する（古い経理状況で上書き保存しないため）
  useEffect(() => { setDraft((d) => ({ ...d, keiriStatus: row.keiriStatus })); }, [row.keiriStatus]);
  const needMemo = draft.keiriStatus === '差し戻し' && !draft.keiriMemo.trim();
  // フォームの内容（「項目名:値 ／ …」で届く）を項目ごとに分けて出す
  const fromForm = noteItems(row.note);
  const formItem = (label: string) => fromForm.find((i) => i.label === label)?.value ?? '';
  const SHOWN_ABOVE = ['所属校舎', '申込講座', 'RED・ネクスタ所属', 'ご紹介友人名', 'お問い合わせ内容'];
  const applied: [string, string][] = [
    ['申込フォーム', row.courseName],
    ['種別', row.kind],
    ['希望コース', row.wish],
    ['申込講座', formItem('申込講座')],
    ['所属校舎', formItem('所属校舎')],
    ['RED・ネクスタ所属', formItem('RED・ネクスタ所属')],
    ['兄弟', row.siblingNames.join('、')],
    ['ご紹介友人名', row.referrer || formItem('ご紹介友人名')],
    ...fromForm.filter((i) => !SHOWN_ABOVE.includes(i.label)).map((i): [string, string] => [i.label, i.value]),
    ['お問い合わせ内容', formItem('お問い合わせ内容')],
  ];
  const blank = row.found ? '（未登録）' : ''; // 台帳の行が無いときは出さない
  const person: [string, string][] = [
    ['校舎（台帳）', [row.campus, row.no ? `#${row.no}` : ''].filter(Boolean).join(' ')],
    ['学校名', row.school],
    // 氏名の4行は、grow へ書き写すときに抜けに気づけるよう、空でも行を出す
    ['ふりがな', row.kana || blank],
    ['生徒名', row.studentName || blank],
    ['保護者ふりがな', row.guardianKana || blank],
    ['保護者名', row.guardianName || blank],
    ['電話番号', row.phone],
    ['メールアドレス', row.email],
    ['郵便番号', row.postal],
    ['住所', row.address],
    ['経路', row.route],
  ];
  return (
    <aside className="kr-panel" aria-label="申込の詳細">
      <header className="kr-panel-head">
        <div>
          <div className="kr-sub">{row.courseName || row.kind}／{shortAppliedAt(row.appliedAt)}</div>
          <h2>{row.studentName || '（氏名なし）'} <small>{[row.grade, row.campus].filter(Boolean).join('・')}</small></h2>
        </div>
        <button type="button" className="ib-ghost" onClick={onClose}>閉じる</button>
      </header>
      <div className="kr-panel-body">
        {message && <p className={`ib-note ${messageErr ? 'ib-note-err' : ''}`} role={messageErr ? 'alert' : 'status'}>{message}</p>}
        {change && <ChangeBox key={change.id} row={row} change={change} busy={saving} onAction={onChangeAction} />}
        <section className="kr-box">
          <div className="kr-label" id="kr-status-label">経理状況</div>
          <div className="kr-seg" role="radiogroup" aria-labelledby="kr-status-label">
            {KEIRI_STATUSES.map((s) => (
              <button
                key={s} type="button" role="radio" aria-checked={draft.keiriStatus === s}
                className={`kr-seg-btn st-${STATUS_CLS[s]} ${draft.keiriStatus === s ? 'on' : ''}`}
                onClick={() => setDraft((d) => ({ ...d, keiriStatus: s }))}
              >{s}</button>
            ))}
          </div>
          {draft.keiriStatus === '請求済み' && (
            <p className="kr-hint">{row.keiriStatus === '請求済み' && row.growDate ? `grow入力：${row.growDate} ${row.growBy}` : `保存すると、grow入力日（今日）と入力者（${userName}）が入ります。`}</p>
          )}
          {draft.keiriStatus === '差し戻し' && (
            <p className="kr-hint">教室の画面への表示は今後の対応です。当面は、確認したい内容を教室へ直接連絡してください。</p>
          )}
          <label className="kr-label" htmlFor="kr-memo">経理メモ{draft.keiriStatus === '差し戻し' && <span className="req">必須</span>}</label>
          <textarea id="kr-memo" rows={3} maxLength={1000} value={draft.keiriMemo} onChange={(e) => setDraft((d) => ({ ...d, keiriMemo: e.target.value }))} placeholder="例：受講コースを教室に確認中" />
          <div className="kr-pay">
            <label className="kr-label" htmlFor="kr-pay">決済方法
              <select id="kr-pay" value={draft.payMethod || '通常'} onChange={(e) => setDraft((d) => ({ ...d, payMethod: e.target.value, paidDate: e.target.value === 'Stripe' ? d.paidDate : '' }))}>
                {PAY_METHODS.map((p) => <option key={p} value={p}>{p === '通常' ? '通常（grow で請求）' : p}</option>)}
              </select>
            </label>
            <label className="kr-label" htmlFor="kr-paid">支払日（Stripe のとき）
              <input id="kr-paid" type="date" value={draft.paidDate} disabled={(draft.payMethod || '通常') !== 'Stripe'} onChange={(e) => setDraft((d) => ({ ...d, paidDate: e.target.value }))} />
            </label>
          </div>
        </section>
        <section>
          <h3>申込の内容（表示のみ）</h3>
          <dl className="kr-dl">
            {applied.filter(([, v]) => v).map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{v}</dd></div>))}
          </dl>
        </section>
        <section>
          <h3>生徒・保護者（表示のみ）</h3>
          {!row.found && <p className="ib-note ib-note-err">台帳の行が見つかりません（削除された可能性があります）。</p>}
          <dl className="kr-dl">
            {person.filter(([, v]) => v).map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{v}</dd></div>))}
          </dl>
        </section>
        <div className="kr-actions">
          {saving && <span className="kr-sub kr-saving" role="status">保存中…</span>}
          <button type="button" className="ib-ghost" onClick={onClose}>やめる</button>
          <button type="button" className="ib-ghost" disabled={saving || needMemo} onClick={() => void onSave({ ...draft, payMethod: draft.payMethod || '通常' }, false)}>保存</button>
          <button type="button" className="ib-primary" disabled={saving || needMemo} onClick={() => void onSave({ ...draft, payMethod: draft.payMethod || '通常' }, true)}>
保存して次の未請求へ
          </button>
        </div>
        {needMemo && <p className="kr-hint">差し戻しにするときは、経理メモを書いてください。</p>}
      </div>
    </aside>
  );
}

/** 小中等部からの変更の申請。中身を見て、処理済みにするか、理由を書いて差し戻す。 */
function ChangeBox({ row, change, busy: rowBusy, onAction }: {
  row: KeiriRow; change: InquiryChange; busy: boolean;
  onAction: (c: InquiryChange, action: ChangeAction, comment?: string) => Promise<string>;
}) {
  const [returning, setReturning] = useState(false);
  const [comment, setComment] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (action: ChangeAction) => {
    if (action === 'return' && !comment.trim()) { setErr('差し戻す理由を書いてください。'); document.getElementById('hk-return')?.focus(); return; }
    setBusy(true);
    setErr('');
    const e = await onAction(change, action, comment.trim());
    setBusy(false);
    setErr(e);
    if (!e) { setReturning(false); setComment(''); }
  };
  const off = busy || rowBusy;
  return (
    <section className={`kr-box hk-box ${change.status === '申請中' ? 'wait' : ''}`} aria-label="変更の申請">
      <h3>変更の申請</h3>
      <ChangeSummary change={change} />
      {change.status === '申請中' && row.keiriStatus === '請求済み' && (
        <p className="ib-note">この申込は請求済みです。grow の請求の直しと、返金が要るかを確かめてください。</p>
      )}
      {change.status === '申請中' && !returning && (
        <>
          <div className="kr-actions">
            <button type="button" className="ib-ghost" disabled={off} onClick={() => setReturning(true)}>差し戻す</button>
            <button type="button" className="ib-primary" disabled={off} onClick={() => void act('done')}>{busy ? '保存中…' : '申請を処理済みにする'}</button>
          </div>
          <p className="kr-hint">{makesSkip(change, row.keiriStatus)
            ? '処理済みにすると、経理状況も「請求不要」になります。'
            : 'grow の金額を直してから、処理済みにしてください。経理状況は変わりません。'}</p>
        </>
      )}
      {returning && (
        <>
          <label className="kr-label" htmlFor="hk-return">差し戻す理由<span className="req">必須</span></label>
          <textarea id="hk-return" rows={3} maxLength={500} autoFocus value={comment} aria-invalid={!!err} onChange={(e) => { setComment(e.target.value); setErr(''); }} placeholder="例：参加する日数を確かめてください…" />
          <div className="kr-actions">
            <button type="button" className="ib-ghost" disabled={off} onClick={() => { setReturning(false); setErr(''); }}>やめる</button>
            <button type="button" className="ib-primary" disabled={off} onClick={() => void act('return')}>{busy ? '保存中…' : '理由を付けて差し戻す'}</button>
          </div>
        </>
      )}
      {change.status === '処理済み' && (
        <div className="kr-actions"><button type="button" className="ib-link" disabled={off} onClick={() => void act('reopen')}>処理済みを取り消す</button></div>
      )}
      {err && <p className="hk-err" role="alert">{err}</p>}
    </section>
  );
}

/** 公開より前に届いた申込を、台帳の備考（HP フォームの記録）から申込履歴へ取り込む。確認 → 取り込み の2段階。 */
function Backfill({ today, onDone }: { today: string; onDone: () => void }) {
  const [since, setSince] = useState(prevMonthFirst(today));
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Extract<BackfillRes, { ok: true }> | null>(null);
  const [text, setText] = useState('');

  async function run(apply: boolean) {
    setBusy(true);
    setText('');
    try {
      const res = await fetch('/api/inquiry-board/keiri/backfill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ since, apply }),
      });
      const j = (await res.json().catch(() => null)) as BackfillRes | null;
      if (!j || !j.ok) { setText(REASON_TEXT[(j && !j.ok && j.reason) || ''] ?? '取り込めませんでした。'); setPreview(null); return; }
      if (j.applied) {
        setPreview(null);
        setText(`${j.count}件を取り込みました。`);
        onDone();
      } else {
        setPreview(j);
        if (!j.count) setText('取り込む申込はありません（すでに申込履歴にあります）。');
      }
    } catch {
      setText('取り込めませんでした。通信の状態を確認してください。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="kr-backfill">
      <summary>過去の申込を取り込む</summary>
      <p className="kr-hint">
        この画面の公開より前に HP フォームから届いた申込を、台帳の備考から申込履歴へ取り込みます。経理状況は「未請求」で入ります。
        何度実行しても二重にはなりません。
      </p>
      <div className="kr-backfill-row">
        <label htmlFor="kr-since">この日以降の申込</label>
        <input id="kr-since" type="date" value={since} max={today} onChange={(e) => { setSince(e.target.value); setPreview(null); }} />
        <button type="button" className="ib-ghost" disabled={busy || !since} onClick={() => void run(false)}>{busy ? '確認中…' : '件数を確認'}</button>
        {preview && preview.count > 0 && (
          <button type="button" className="ib-primary" disabled={busy} onClick={() => void run(true)}>{preview.count}件を取り込む</button>
        )}
      </div>
      {preview && preview.count > 0 && (
        <ul className="kr-backfill-list">
          {Object.entries(preview.byForm).sort((a, b) => b[1] - a[1]).map(([f, n]) => <li key={f}>{f}：{n}件</li>)}
        </ul>
      )}
      {text && <p className="kr-hint" role="status">{text}</p>}
    </details>
  );
}
