'use client';

// 門配管理「スキマ応募」（/monpai/sukima）。管理部門（人事）だけが使う。
//   応募      … 採用LINEの応募画面（/sukima）から来た応募を、門配ごとに見る。［担当にする］で門配の担当欄と門配スタッフの名簿に入る。
//               担当にした・見送ったあとは、採用LINEのチャットで本人に送る文の下書きを出す（人事が見直して送る。通数は使わない）
//   募集中の回 … 応募画面に出ている門配の一覧。回ごとに募集を締め切る／再開する
//   発信      … インスタ用の画像（フィード 4:5・ストーリーズ 9:16）とキャプション、採用LINEの応答メッセージの文
// 応募の入り口は採用LINEだけ（インスタから応募画面にはつながない。人事、2026-11-30）。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SUKIMA_COPY, confirmMessage, dayLabel, declineMessage, instagramCaption, lineReplyText, timeLabel,
  type EntryStatus, type SukimaEntry, type SukimaPerson, type SukimaSlot,
} from '@/lib/monpai/sukima';
import { reasonText } from '@/lib/monpai/client';

type Rec = {
  id: string; date: string; time: string; district: string; school: string; staff1: string; staff2: string;
  status: string; done: number | null; closed: boolean; open: boolean;
};
type Data = { today: string; window: { from: string; to: string }; records: Rec[]; entries: SukimaEntry[]; people: SukimaPerson[]; staffLoginUrl: string };
type View = 'entries' | 'slots' | 'post';
type Draft = { title: string; text: string };

const STATE_LABEL: Record<EntryStatus, string> = { 応募: '返事待ち', 担当: '担当', 見送り: '見送り', 取消: '本人が取消' };
const EXTRA_REASON: Record<string, string> = {
  record_missing: 'この門配の記録が見つかりません（削除された可能性があります）。',
  record_canceled: 'この門配は中止になっています。',
  canceled: '本人が取り消した応募です。',
  person_missing: '応募者の情報が見つかりません。',
};
const why = (r: string) => EXTRA_REASON[r] ?? reasonText(r);

export default function MonpaiSukimaUI({ canEdit, liffUrl }: { canEdit: boolean; liffUrl: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>('entries');
  const [showOld, setShowOld] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);

  const load = useCallback(async () => {
    const j = await fetch('/api/monpai/sukima', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (!j?.ok) return setMsg(why(j?.reason ?? 'network_error'));
    setMsg('');
    setData(j);
  }, []);
  useEffect(() => { if (canEdit) load(); }, [canEdit, load]);

  const people = useMemo(() => new Map((data?.people ?? []).map((p) => [p.lineUserId, p])), [data]);
  const recs = useMemo(() => new Map((data?.records ?? []).map((r) => [r.id, r])), [data]);
  const openSlots: SukimaSlot[] = useMemo(
    () => (data?.records ?? []).filter((r) => r.open).map((r) => ({ id: r.id, date: r.date, week: '', time: r.time, district: r.district, school: r.school })),
    [data],
  );

  // 応募を門配ごとにまとめる（今日以降の門配が先。過ぎた門配は「過ぎた回も見る」で出す）
  const groups = useMemo(() => {
    if (!data) return [];
    const m = new Map<string, SukimaEntry[]>();
    data.entries.forEach((e) => m.set(e.recordId, [...(m.get(e.recordId) ?? []), e]));
    return Array.from(m.entries())
      .map(([recordId, es]) => ({ recordId, rec: recs.get(recordId) ?? null, head: es[0], entries: es }))
      .filter((g) => showOld || g.head.date >= data.today)
      .sort((a, b) => (a.head.date + a.head.time).localeCompare(b.head.date + b.head.time));
  }, [data, recs, showOld]);

  const waiting = data?.entries.filter((e) => e.status === '応募' && e.date >= data.today).length ?? 0;
  const assigned = data?.entries.filter((e) => e.status === '担当' && e.date >= data.today).length ?? 0;

  async function act(body: Record<string, unknown>, after?: () => void) {
    setBusy(true);
    setMsg('');
    const j = await fetch('/api/monpai/sukima', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (!j?.ok) return setMsg(j?.errors?.join(' ') || why(j?.reason ?? 'network_error'));
    after?.();
    await load();
    return j;
  }

  function assign(e: SukimaEntry, p: SukimaPerson) {
    act({ action: 'assign', entryId: e.id }, () => {
      const mine = (data?.entries ?? []).filter((x) => x.lineUserId === e.lineUserId && (x.status === '担当' || x.id === e.id) && x.date >= (data?.today ?? ''));
      setDraft({ title: `${p.name}さんへの連絡（担当にした回）`, text: confirmMessage(p.name, mine, data?.staffLoginUrl ?? '') });
    });
  }

  function decline(e: SukimaEntry, p: SukimaPerson) {
    if (e.status === '担当' && !confirm(`${p.name}さんを、この門配の担当から外して見送りにしますか？`)) return;
    act({ action: 'decline', entryId: e.id }, () => setDraft({ title: `${p.name}さんへの連絡（見送り）`, text: declineMessage(p.name, [e]) }));
  }

  if (!canEdit) {
    return (
      <div className="mp">
        <div className="mp-toolbar"><h1 className="mp-h1">スキマ応募</h1></div>
        <div className="mp-note">スキマバイトの応募（名前・連絡先）は、管理部門（人事）が確認して担当に入れます。担当に入った人は月間一覧の担当欄に出ます。</div>
      </div>
    );
  }

  return (
    <div className="mp mp-sukima">
      <div className="mp-toolbar">
        <h1 className="mp-h1">スキマ応募</h1>
        <div className="mp-tabs">
          <button className={`mp-tab ${view === 'entries' ? 'active' : ''}`} onClick={() => setView('entries')}>応募{waiting > 0 && <span className="mp-badge">{waiting}</span>}</button>
          <button className={`mp-tab ${view === 'slots' ? 'active' : ''}`} onClick={() => setView('slots')}>募集中の回</button>
          <button className={`mp-tab ${view === 'post' ? 'active' : ''}`} onClick={() => setView('post')}>発信（インスタ・LINE）</button>
        </div>
      </div>
      <div className="mp-note mp-note-info">
        採用LINEの応募画面に、今後の門配（{data ? `${dayLabel(data.window.from)}〜${dayLabel(data.window.to)}` : '…'}の予定）を出しています。
        応募が来ると、本人のトークから採用LINEのチャットに「【門配スキマ応募】」が届きます。ここで［担当にする］を押すと、門配の担当欄と門配スタッフの名簿（所属「スキマバイト」）に入ります。
      </div>
      {msg && <div className="mp-note warn">{msg}</div>}
      {!data && !msg && <p className="mp-loading">読み込んでいます…</p>}

      {data && view === 'entries' && (
        <>
          <div className="ib-summary">
            <div className="ib-sum warn"><b>{waiting}</b><span>返事待ち</span></div>
            <div className="ib-sum"><b>{assigned}</b><span>担当に入れた</span></div>
            <div className="ib-sum"><b>{openSlots.length}</b><span>募集中の回</span></div>
          </div>
          <label className="mp-check"><input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} />過ぎた回（30日前まで）も見る</label>
          {groups.length === 0 && <div className="mp-empty">まだ応募はありません。「発信」からインスタの画像を作って、募集を知らせましょう。</div>}
          {groups.map((g) => (
            <section key={g.recordId} className="mp-card mp-sk-group">
              <div className="mp-sk-head">
                <div>
                  <b>{dayLabel(g.head.date)} {timeLabel(g.rec?.time ?? g.head.time)}</b>
                  <span className="mp-sk-where">{g.head.district}地区・{g.head.school}</span>
                  {!g.rec && <span className="mp-sk-flag">記録が見つかりません</span>}
                  {g.rec?.status === '中止' && <span className="mp-sk-flag">中止</span>}
                  {g.rec?.closed && <span className="mp-sk-flag muted">募集を締め切り</span>}
                </div>
                {g.rec && <div className="mp-sk-staff">担当：{[g.rec.staff1, g.rec.staff2].filter(Boolean).join('、') || '（未定）'}</div>}
              </div>
              <table className="mp-summary">
                <thead><tr><th>応募者</th><th>所属</th><th>連絡先</th><th>応募日時</th><th>状態</th><th /></tr></thead>
                <tbody>
                  {g.entries.map((e) => {
                    const p = people.get(e.lineUserId);
                    return (
                      <tr key={e.id} className={e.status === '取消' || e.status === '見送り' ? 'mp-muted' : ''}>
                        <td>
                          <b>{p?.name ?? '（不明）'}</b>{p?.kana && <span className="mp-sk-kana">{p.kana}</span>}
                          {e.message && <div className="mp-sk-msg">「{e.message}」</div>}
                        </td>
                        <td>{p?.affiliation}</td>
                        <td>{p?.lineName && <div>LINE：{p.lineName}</div>}{p?.phone && <div>{p.phone}</div>}</td>
                        <td>{e.createdAt}</td>
                        <td><span className={`mp-sk-state s-${e.status}`}>{STATE_LABEL[e.status]}</span></td>
                        <td className="mp-row-actions">
                          {p && e.status === '応募' && <>
                            <button className="mp-btn primary" disabled={busy || !g.rec || g.rec.status === '中止'} onClick={() => assign(e, p)}>担当にする</button>
                            <button className="mp-btn" disabled={busy} onClick={() => decline(e, p)}>見送り</button>
                          </>}
                          {p && e.status === '担当' && <>
                            <button className="mp-btn" disabled={busy} onClick={() => setDraft({ title: `${p.name}さんへの連絡（担当にした回）`, text: confirmMessage(p.name, [e], data.staffLoginUrl) })}>連絡の文</button>
                            <button className="mp-btn" disabled={busy} onClick={() => confirm(`${p.name}さんを、この門配の担当から外しますか？（応募は「返事待ち」に戻ります）`) && act({ action: 'unassign', entryId: e.id })}>担当を外す</button>
                          </>}
                          {(e.status === '見送り' || e.status === '取消') && (
                            <button className="mp-btn" disabled={busy} onClick={() => act({ action: 'reopen', entryId: e.id })}>返事待ちに戻す</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          ))}
          <p className="mp-legend">
            担当にした人は、スタッフ用画面（{data.staffLoginUrl}）に 所属「スキマバイト」→名前 でログインして、配った部数を報告できます。
            同じ名前の人がすでに名簿にいるときは、名簿には足しません。応募の記録は、門配の日から1年たつと自動で消えます。
          </p>
        </>
      )}

      {data && view === 'slots' && (
        <SlotsView data={data} busy={busy} onToggle={(r) => act({ action: r.closed ? 'open' : 'close', recordId: r.id })} />
      )}

      {data && view === 'post' && <PostView slots={openSlots} liffUrl={liffUrl} />}

      {draft && <DraftModal draft={draft} onClose={() => setDraft(null)} />}
    </div>
  );
}

// ---- 募集中の回 ---------------------------------------------------------------

function SlotsView({ data, busy, onToggle }: { data: Data; busy: boolean; onToggle: (r: Rec) => void }) {
  const counts = useMemo(() => {
    const m = new Map<string, { wait: number; ok: number }>();
    data.entries.forEach((e) => {
      const c = m.get(e.recordId) ?? { wait: 0, ok: 0 };
      if (e.status === '応募') c.wait++;
      if (e.status === '担当') c.ok++;
      m.set(e.recordId, c);
    });
    return m;
  }, [data]);
  const rows = data.records.filter((r) => r.date >= data.today && r.date <= data.window.to);
  return (
    <>
      <p className="mp-legend">
        応募画面には、今後の門配のうち中止・報告済みでないもの（{dayLabel(data.window.from)}〜{dayLabel(data.window.to)}）を出します。
        人がそろった回は［締め切る］で応募画面から外せます。
      </p>
      <div className="ib-table-wrap">
        <table className="mp-summary">
          <thead><tr><th>日付</th><th>時間</th><th>地区・学校</th><th>担当</th><th className="mp-num">返事待ち</th><th className="mp-num">担当に入れた</th><th>応募画面</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => {
              const c = counts.get(r.id);
              const state = r.status === '中止' ? '中止' : r.done != null ? '報告済み' : r.closed ? '締め切り' : r.open ? '募集中' : r.date < data.window.from ? '受付終了（直前）' : '期間外';
              return (
                <tr key={r.id} className={r.open ? '' : 'mp-muted'}>
                  <td>{dayLabel(r.date)}</td>
                  <td>{timeLabel(r.time)}</td>
                  <td>{r.district}・<b>{r.school}</b></td>
                  <td>{[r.staff1, r.staff2].filter(Boolean).join('、') || '（未定）'}</td>
                  <td className="mp-num">{c?.wait || ''}</td>
                  <td className="mp-num">{c?.ok || ''}</td>
                  <td>{state}</td>
                  <td className="mp-row-actions">
                    {(r.open || r.closed) && (
                      <button className="mp-btn" disabled={busy} onClick={() => onToggle(r)}>{r.closed ? '再開する' : '締め切る'}</button>
                    )}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={8} className="mp-muted">今後の門配の予定がありません。月間一覧で門配を入れると、ここと応募画面に出ます。</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ---- 連絡の文の下書き ------------------------------------------------------------

function copy(text: string, done: () => void) {
  navigator.clipboard?.writeText(text).then(done).catch(() => alert('コピーできませんでした。文を選んでコピーしてください。'));
}

function DraftModal({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const [text, setText] = useState(draft.text);
  const [copied, setCopied] = useState(false);
  return (
    <div className="mp-modal-bg" onClick={onClose}>
      <div className="mp-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="mp-modal-head"><h2>{draft.title}</h2></div>
        <div className="mp-form">
          <p className="mp-legend" style={{ margin: 0 }}>
            採用LINEのチャット（【採用】智翔館公式）で、本人のトークに貼って送ってください。チャットから1人に送る分は通数を使いません。
            集合場所・持ち物など、回ごとに違うことは書き足してください。
          </p>
          <textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="mp-modal-foot">
          <a className="mp-btn" href="https://manager.line.biz/account/@271yqsvj/chat/" target="_blank" rel="noopener noreferrer">採用LINEのチャットを開く</a>
          <span className="mp-spacer" />
          <button className="mp-btn" onClick={onClose}>閉じる</button>
          <button className="mp-btn primary" onClick={() => copy(text, () => setCopied(true))}>{copied ? 'コピーしました' : '文をコピー'}</button>
        </div>
      </div>
    </div>
  );
}

// ---- 発信（インスタの画像・キャプション、LINE の応答メッセージ） ---------------------------------

type Size = 'feed' | 'story';
const SIZES: Record<Size, { w: number; h: number; label: string }> = {
  feed: { w: 1080, h: 1350, label: 'フィード（4:5）' },
  story: { w: 1080, h: 1920, label: 'ストーリーズ（9:16）' },
};

function PostView({ slots, liffUrl }: { slots: SukimaSlot[]; liffUrl: string }) {
  const [days, setDays] = useState(14);
  const [size, setSize] = useState<Size>('feed');
  const [copied, setCopied] = useState('');
  const ref = useRef<HTMLCanvasElement>(null);
  const pick = useMemo(() => {
    if (!slots.length) return [];
    const until = new Date(`${slots[0].date}T00:00:00Z`);
    until.setUTCDate(until.getUTCDate() + days);
    const last = until.toISOString().slice(0, 10);
    return slots.filter((s) => s.date < last);
  }, [slots, days]);
  const caption = useMemo(() => instagramCaption(pick), [pick]);
  const reply = lineReplyText(liffUrl || 'https://liff.line.me/（LIFF の ID）');

  useEffect(() => {
    const c = ref.current;
    if (c) drawPoster(c, pick, size);
  }, [pick, size]);

  function save() {
    const c = ref.current;
    if (!c) return;
    c.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = `sukima-monpai-${size}-${pick[0]?.date ?? 'none'}.jpg`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, 'image/jpeg', 0.92);
  }

  const done = (k: string) => () => { setCopied(k); setTimeout(() => setCopied(''), 2000); };

  return (
    <div className="mp-sk-post">
      <section className="mp-card">
        <h2 className="mp-h2" style={{ marginTop: 0 }}>インスタ用の画像</h2>
        <p className="mp-legend" style={{ marginTop: 0 }}>
          募集中の回から作ります。応募の入り口は採用LINEだけなので、画像とキャプションでは「採用LINEに登録して『{SUKIMA_COPY.keyword}』と送る」を案内します。
          ストーリーズでは、リンクのスタンプに採用LINEの友だち追加（{SUKIMA_COPY.lineAddUrl}）を付けてください。
        </p>
        <div className="mp-add-row">
          <label>載せる期間
            <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={7}>最初の回から1週間</option>
              <option value={14}>最初の回から2週間</option>
              <option value={35}>募集中の回すべて</option>
            </select>
          </label>
          <label>大きさ
            <select value={size} onChange={(e) => setSize(e.target.value as Size)}>
              {(Object.keys(SIZES) as Size[]).map((k) => <option key={k} value={k}>{SIZES[k].label}</option>)}
            </select>
          </label>
          <button className="mp-btn primary" disabled={!pick.length} onClick={save}>画像を保存（JPEG）</button>
        </div>
        {!pick.length && <div className="mp-note">募集中の回がないため、画像を作れません。</div>}
        <canvas ref={ref} className={`mp-sk-canvas ${size}`} width={SIZES[size].w} height={SIZES[size].h} />
      </section>

      <section className="mp-card">
        <h2 className="mp-h2" style={{ marginTop: 0 }}>インスタのキャプション</h2>
        <textarea className="mp-sk-text" rows={14} readOnly value={caption} />
        <button className="mp-btn" onClick={() => copy(caption, done('caption'))}>{copied === 'caption' ? 'コピーしました' : 'キャプションをコピー'}</button>
      </section>

      <section className="mp-card">
        <h2 className="mp-h2" style={{ marginTop: 0 }}>採用LINE</h2>
        {!liffUrl && <div className="mp-note">応募画面の LIFF がまだ設定されていません（環境変数 SUKIMA_LIFF_ID）。設定すると、ここに応募画面の URL が出ます。</div>}
        {liffUrl && <p className="mp-legend" style={{ marginTop: 0 }}>応募画面の URL：<a href={liffUrl} target="_blank" rel="noopener noreferrer">{liffUrl}</a>（リッチメニューのボタンにもこの URL を付けます）</p>}
        <p className="mp-legend">キーワード「{SUKIMA_COPY.keyword}」の応答メッセージの文（応答メッセージとリッチメニューは通数を使いません）：</p>
        <textarea className="mp-sk-text" rows={8} readOnly value={reply} />
        <button className="mp-btn" onClick={() => copy(reply, done('reply'))}>{copied === 'reply' ? 'コピーしました' : '応答メッセージの文をコピー'}</button>
      </section>
    </div>
  );
}

// ---- 画像を描く（ブラウザの canvas。書体は端末のもの：Mac はヒラギノ） ------------------------------

const NAVY = '#0e2c44';
const BLUE = '#1f4e78';
const YELLOW = '#fdd000';
const FONT = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", "Meiryo", sans-serif';

function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, maxW: number): number {
  let s = size;
  ctx.font = `${weight} ${s}px ${FONT}`;
  while (ctx.measureText(text).width > maxW && s > 14) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${FONT}`;
  }
  return s;
}

function pill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, size: number, fg: string, bg: string): number {
  ctx.font = `700 ${size}px ${FONT}`;
  const w = ctx.measureText(text).width + size * 1.2;
  const h = size * 1.7;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + size * 0.6, y + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  return w;
}

/**
 * 募集の画像。フィード（1080×1350）は、採用サイトの Instagram フィードで正方形（中央 1080×1080）に切り抜かれても
 * 文字が欠けないよう、文字はすべて y=135〜1215 の中に置く。ストーリーズは上下の 250px に文字を置かない（アプリの表示と重なる）。
 */
function drawPoster(c: HTMLCanvasElement, slots: SukimaSlot[], size: Size) {
  const { w, h } = SIZES[size];
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return;
  const story = size === 'story';
  // 大きさごとの寸法（フィード／ストーリーズ）
  const L = story
    ? { top: 250, bottom: h - 300, band: 450, kicker: 42, title: 108, chip: 32, head: 44, row: 66, day: 38, time: 34, place: 36, dayW: 236, timeW: 236, cta: 270 }
    : { top: 135, bottom: 1215, band: 380, kicker: 36, title: 88, chip: 28, head: 38, row: 52, day: 33, time: 30, place: 32, dayW: 212, timeW: 212, cta: 172 };
  const X = 80;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  // 上の紺の帯
  const bandH = L.top + L.band;
  ctx.fillStyle = NAVY;
  ctx.fillRect(0, 0, w, bandH);
  let y = L.top + L.kicker + 24;
  ctx.fillStyle = YELLOW;
  ctx.font = `700 ${L.kicker}px ${FONT}`;
  ctx.fillText('スキマバイト募集中｜智翔館', X, y);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${L.title}px ${FONT}`;
  y += L.title * 1.2;
  ctx.fillText('校門前の', X, y);
  y += L.title * 1.15;
  ctx.fillText('チラシ配布', X, y);
  let px = X;
  const py = y + L.chip * 1.1;
  for (const chip of [SUKIMA_COPY.wage, SUKIMA_COPY.length, '1回だけでもOK']) {
    px += pill(ctx, px, py, chip, L.chip, NAVY, '#ffffff') + 12;
  }

  // 近いうちの回
  y = bandH + L.head + 36;
  ctx.fillStyle = BLUE;
  ctx.font = `800 ${L.head}px ${FONT}`;
  ctx.fillText('近いうちの回', X, y);
  ctx.fillStyle = YELLOW;
  ctx.fillRect(X, y + 12, 110, 7);

  const listTop = y + L.row + 6;
  const room = Math.max(1, Math.floor((L.bottom - L.cta - 24 - listTop) / L.row) + 1);
  const shown = slots.slice(0, slots.length > room ? room - 1 : room);
  y = listTop;
  for (const s of shown) {
    ctx.fillStyle = NAVY;
    ctx.font = `800 ${L.day}px ${FONT}`;
    ctx.fillText(dayLabel(s.date), X, y);
    ctx.font = `700 ${L.time}px ${FONT}`;
    ctx.fillStyle = BLUE;
    ctx.fillText(timeLabel(s.time), X + L.dayW, y);
    const place = `${s.district}・${s.school}`;
    const fs = fit(ctx, place, 700, L.place, w - X * 2 - L.dayW - L.timeW);
    ctx.font = `700 ${fs}px ${FONT}`;
    ctx.fillStyle = '#14243a';
    ctx.fillText(place, X + L.dayW + L.timeW, y);
    ctx.fillStyle = '#e3e9f0';
    ctx.fillRect(X, y + L.row * 0.34, w - X * 2, 2);
    y += L.row;
  }
  if (slots.length > shown.length) {
    ctx.fillStyle = '#5b6878';
    ctx.font = `700 ${L.time}px ${FONT}`;
    ctx.fillText(`ほか ${slots.length - shown.length}回。くわしくは採用LINEで`, X, y);
  }

  // 応募のしかた（採用LINE）
  const by = L.bottom - L.cta;
  ctx.fillStyle = BLUE;
  ctx.beginPath();
  ctx.roundRect(X - 20, by, w - (X - 20) * 2, L.cta, 26);
  ctx.fill();
  const head = story ? 50 : 40;
  const sub = story ? 34 : 28;
  let cy = by + head + (story ? 34 : 22);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${head}px ${FONT}`;
  ctx.fillText('応募は採用LINEから', X + 10, cy);
  const l1 = `友だち追加 → 「${SUKIMA_COPY.keyword}」と送る`;
  ctx.font = `700 ${fit(ctx, l1, 700, sub, w - X * 2 - 20)}px ${FONT}`;
  cy += sub + (story ? 26 : 16);
  ctx.fillText(l1, X + 10, cy);
  ctx.fillStyle = YELLOW;
  ctx.font = `800 ${sub}px ${FONT}`;
  cy += sub + (story ? 18 : 10);
  ctx.fillText(`LINE ID ${SUKIMA_COPY.lineId}`, X + 10, cy);
  if (story) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 28px ${FONT}`;
    ctx.fillText('↓ 下のリンクから友だち追加できます', X + 10, cy + 54);
  }
}
