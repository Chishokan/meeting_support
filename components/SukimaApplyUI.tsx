'use client';

// スキマバイト（門配）の応募画面（/sukima）。採用LINEの中で開く（LIFF）。スマホで使う。
//   1. LINE ログイン（LIFF）で本人を確かめる。友だち追加がまだなら、先に追加してもらう
//   2. 門配管理の今後の門配から、出られる回を選ぶ（日付・時間・地区・学校）
//   3. 名前・所属などを入れて応募 → 本人のトークから採用LINEへ「【門配スキマ応募】…」を送る（担当がチャットで気づく）
//   4. 自分の応募（返事待ち・決定・見送り）を見られる。返事待ちのものは取り消せる
// 読み書きは /api/sukima だけ。API には毎回 LINE の ID トークンを付け、サーバで確かめる。

import { useCallback, useEffect, useMemo, useState } from 'react';
import { SUKIMA_COPY, SUKIMA_MAX_PICK, dayLabel, timeLabel, type EntryStatus, type SukimaSlot } from '@/lib/monpai/sukima';

type Liff = typeof import('@line/liff').default;
type MyEntry = { id: string; recordId: string; date: string; time: string; district: string; school: string; status: EntryStatus };
type Form = { name: string; kana: string; affiliation: string; phone: string; message: string };
type Phase = 'loading' | 'ready' | 'done' | 'error';

const STATUS_LABEL: Record<EntryStatus, string> = { 応募: '返事待ち', 担当: '決まりました', 見送り: '今回は見送り', 取消: '取り消し' };

function devToken(): string {
  try {
    let id = localStorage.getItem('sukima-dev-id');
    if (!id) {
      id = Math.random().toString(36).slice(2, 12);
      localStorage.setItem('sukima-dev-id', id);
    }
    return `dev:${id}`;
  } catch {
    return 'dev:local0001';
  }
}

export default function SukimaApplyUI({ liffId, devMode }: { liffId: string; devMode: boolean }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [liff, setLiff] = useState<Liff | null>(null);
  const [token, setToken] = useState('');
  const [lineName, setLineName] = useState('');
  const [friend, setFriend] = useState<boolean | null>(null);
  const [inChat, setInChat] = useState(false);
  const [slots, setSlots] = useState<SukimaSlot[]>([]);
  const [mine, setMine] = useState<MyEntry[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [f, setF] = useState<Form>({ name: '', kana: '', affiliation: '', phone: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [errs, setErrs] = useState<string[]>([]);
  const [result, setResult] = useState<{ added: SukimaSlot[]; already: SukimaSlot[]; sent: boolean } | null>(null);

  const relogin = useCallback((l: Liff | null) => {
    if (!l) return;
    try { l.logout(); } catch {}
    l.login({ redirectUri: window.location.href });
  }, []);

  const loadMine = useCallback(async (t: string, l: Liff | null) => {
    const res = await fetch('/api/sukima/me', { headers: { Authorization: `Bearer ${t}` }, cache: 'no-store' });
    if (res.status === 401) { relogin(l); return false; }
    const j = await res.json().catch(() => null);
    if (!j?.ok) return true;
    setMine(j.entries ?? []);
    if (j.person) setF((p) => ({ ...p, ...j.person, message: p.message }));
    if (j.lineName) setLineName((n) => n || j.lineName);
    return true;
  }, [relogin]);

  const loadSlots = useCallback(async () => {
    const j = await fetch('/api/sukima/slots', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (!j?.ok) throw new Error('slots');
    setSlots(j.slots ?? []);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        let t = '';
        let l: Liff | null = null;
        if (devMode) {
          t = devToken();
          setLineName('テスト（手元）');
          setFriend(true);
        } else {
          if (!liffId) {
            setError('応募画面の準備がまだできていません。採用LINEのトークで「質問があります」と送ってください。');
            setPhase('error');
            return;
          }
          l = (await import('@line/liff')).default;
          await l.init({ liffId });
          setLiff(l);
          if (!l.isLoggedIn()) {
            l.login({ redirectUri: window.location.href });
            return;
          }
          t = l.getIDToken() ?? '';
          if (!t) { relogin(l); return; }
          const prof = await l.getProfile().catch(() => null);
          if (prof?.displayName) setLineName(prof.displayName);
          const fr = await l.getFriendship().catch(() => null);
          setFriend(fr ? fr.friendFlag : null);
          setInChat(l.isInClient() && l.getContext()?.type === 'utou');
        }
        setToken(t);
        await loadSlots();
        if (!(await loadMine(t, l))) return;
        setPhase('ready');
      } catch {
        setError('読み込めませんでした。少し時間をおいて、採用LINEのメニューからもう一度開いてください。');
        setPhase('error');
      }
    })();
  }, [devMode, liffId, loadMine, loadSlots, relogin]);

  const appliedIds = useMemo(() => new Set(mine.filter((e) => e.status === '応募' || e.status === '担当').map((e) => e.recordId)), [mine]);
  const byDate = useMemo(() => {
    const m = new Map<string, SukimaSlot[]>();
    slots.forEach((s) => m.set(s.date, [...(m.get(s.date) ?? []), s]));
    return Array.from(m.entries());
  }, [slots]);
  const districts = useMemo(() => Array.from(new Set(slots.map((s) => s.district))), [slots]);
  const [district, setDistrict] = useState('');
  const shown = district ? byDate.map(([d, xs]) => [d, xs.filter((x) => x.district === district)] as const).filter(([, xs]) => xs.length) : byDate;

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= SUKIMA_MAX_PICK ? p : [...p, id]));
  const set = (k: keyof Form, v: string) => setF((p) => ({ ...p, [k]: v }));

  async function submit() {
    setBusy(true);
    setErrs([]);
    const res = await fetch('/api/sukima/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ recordIds: picked, ...f }),
    });
    if (res.status === 401) { setBusy(false); relogin(liff); return; }
    const j = await res.json().catch(() => null);
    if (!j?.ok) {
      setBusy(false);
      setErrs(j?.errors?.length ? j.errors : ['送れませんでした。電波のよいところで、もう一度押してください。']);
      if (j?.reason === 'closed') { await loadSlots().catch(() => {}); setPicked([]); }
      return;
    }
    // 本人のトークから採用LINEへ応募の文を送る（担当がチャットで気づけるように。通数は使わない）
    let sent = false;
    if (liff && inChat && j.message && (j.added?.length ?? 0) > 0) {
      sent = await liff.sendMessages([{ type: 'text', text: j.message }]).then(() => true).catch(() => false);
    }
    setResult({ added: j.added ?? [], already: j.already ?? [], sent });
    await loadMine(token, liff).catch(() => {});
    setPicked([]);
    setBusy(false);
    setPhase('done');
    window.scrollTo({ top: 0 });
  }

  async function cancel(e: MyEntry) {
    if (!confirm(`${dayLabel(e.date)} ${e.school} の応募を取り消しますか？`)) return;
    const res = await fetch('/api/sukima/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ entryId: e.id }),
    });
    if (res.status === 401) { relogin(liff); return; }
    const j = await res.json().catch(() => null);
    if (!j?.ok) { alert('取り消せませんでした。担当が決まったあとの取り消しは、採用LINEのトークで連絡してください。'); return; }
    if (liff && inChat) {
      await liff.sendMessages([{ type: 'text', text: `【門配スキマ応募の取り消し】\n${f.name}です。次の回の応募を取り消しました。\n・${dayLabel(e.date)} ${timeLabel(e.time)}　${e.district}地区・${e.school}` }]).catch(() => {});
    }
    await loadMine(token, liff);
  }

  const close = () => { if (liff?.isInClient()) liff.closeWindow(); else window.location.href = SUKIMA_COPY.lineAddUrl; };

  const ready = picked.length > 0 && f.name.trim().length >= 2 && f.affiliation.trim() && friend !== false;

  return (
    <div className="skm">
      <header className="skm-hero">
        <p className="skm-kicker">智翔館のスキマバイト</p>
        <h1 className="skm-title">校門前の<br />チラシ配布</h1>
        <ul className="skm-chips">
          <li>{SUKIMA_COPY.wage}</li>
          <li>{SUKIMA_COPY.length}</li>
          <li>1回だけでもOK</li>
        </ul>
      </header>

      {devMode && <p className="skm-dev">手元の確認用の画面です（LINE につながず、試しのアカウントで動いています）。</p>}

      {phase === 'loading' && <p className="skm-muted skm-pad">読み込んでいます…</p>}
      {phase === 'error' && <div className="skm-box skm-box-err">{error}</div>}

      {phase === 'done' && result && (
        <section className="skm-box skm-box-ok">
          <h2 className="skm-h2">応募を受け付けました</h2>
          {result.added.length > 0 && (
            <ul className="skm-list">{result.added.map((s) => <li key={s.id}>{dayLabel(s.date)} {timeLabel(s.time)}　{s.district}・{s.school}</li>)}</ul>
          )}
          {result.already.length > 0 && <p className="skm-fine">すでに応募していた回：{result.already.map((s) => `${dayLabel(s.date)} ${s.school}`).join('、')}</p>}
          <p>{SUKIMA_COPY.contact}</p>
          {!result.sent && result.added.length > 0 && <p className="skm-fine">採用LINEのトークに、応募したことをひとこと送っておくと確実です。</p>}
          <div className="skm-actions">
            <button className="skm-btn primary" onClick={close}>トークに戻る</button>
            <button className="skm-btn" onClick={() => setPhase('ready')}>ほかの回も見る</button>
          </div>
        </section>
      )}

      {(phase === 'ready' || phase === 'done') && (
        <>
          {phase === 'ready' && (
            <section className="skm-pad">
              <p className="skm-lead">{SUKIMA_COPY.lead}</p>
              <dl className="skm-terms">
                <dt>時給</dt><dd>{SUKIMA_COPY.wage}（{SUKIMA_COPY.transport}）</dd>
                <dt>時間</dt><dd>{SUKIMA_COPY.length}（1時間単位）。下校の時間に合わせて配ります。{SUKIMA_COPY.lightWork}</dd>
                <dt>場所</dt><dd>佐世保市内の中学校・小学校の校門前</dd>
              </dl>
            </section>
          )}

          {mine.length > 0 && (
            <section className="skm-pad">
              <h2 className="skm-h2">あなたの応募</h2>
              <ul className="skm-mine">
                {mine.map((e) => (
                  <li key={e.id} className={`s-${e.status}`}>
                    <span className="skm-mine-when">{dayLabel(e.date)} {timeLabel(e.time)}</span>
                    <span className="skm-mine-where">{e.district}地区・{e.school}</span>
                    <span className={`skm-state s-${e.status}`}>{STATUS_LABEL[e.status]}</span>
                    {e.status === '応募' && phase === 'ready' && <button className="skm-link" onClick={() => cancel(e)}>取り消す</button>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {phase === 'ready' && (
            <>
              {friend === false && (
                <div className="skm-box skm-box-warn">
                  <p>応募の前に、採用LINE（{SUKIMA_COPY.lineId}）を友だち追加してください。連絡はこのLINEで行います。</p>
                  <a className="skm-btn primary" href={SUKIMA_COPY.lineAddUrl}>友だち追加する</a>
                </div>
              )}

              <section className="skm-pad">
                <h2 className="skm-h2">出られる回を選ぶ</h2>
                {slots.length === 0 ? (
                  <p className="skm-box">いまは募集中の回がありません。新しい回が決まったら、採用LINEとインスタでお知らせします。</p>
                ) : (
                  <>
                    {districts.length > 1 && (
                      <div className="skm-filter" role="group" aria-label="地区でしぼる">
                        <button className={!district ? 'on' : ''} onClick={() => setDistrict('')}>すべて</button>
                        {districts.map((d) => <button key={d} className={district === d ? 'on' : ''} onClick={() => setDistrict(d)}>{d}</button>)}
                      </div>
                    )}
                    {shown.map(([date, xs]) => (
                      <div key={date} className="skm-day">
                        <h3 className="skm-day-h">{dayLabel(date)}</h3>
                        {xs.map((s) => {
                          const applied = appliedIds.has(s.id);
                          const on = picked.includes(s.id);
                          return (
                            <label key={s.id} className={`skm-slot ${on ? 'on' : ''} ${applied ? 'applied' : ''}`}>
                              <input type="checkbox" checked={on} disabled={applied} onChange={() => toggle(s.id)} />
                              <span className="skm-slot-time">{timeLabel(s.time)}</span>
                              <span className="skm-slot-where">{s.district}地区・<b>{s.school}</b> 校門前</span>
                              {applied && <span className="skm-slot-tag">応募済み</span>}
                            </label>
                          );
                        })}
                      </div>
                    ))}
                    <p className="skm-fine">1回の応募で{SUKIMA_MAX_PICK}回まで選べます。</p>
                  </>
                )}
              </section>

              {slots.length > 0 && (
                <section className="skm-pad">
                  <h2 className="skm-h2">あなたのこと</h2>
                  {lineName && <p className="skm-fine">LINE「{lineName}」さんとして応募します。</p>}
                  <label className="skm-field">お名前（フルネーム）<input value={f.name} autoComplete="name" placeholder="例 山田 太郎" onChange={(e) => set('name', e.target.value)} /></label>
                  <label className="skm-field">ふりがな<input value={f.kana} placeholder="例 やまだ たろう" onChange={(e) => set('kana', e.target.value)} /></label>
                  <label className="skm-field">所属<input value={f.affiliation} placeholder="例 長崎県立大学2年／社会人" onChange={(e) => set('affiliation', e.target.value)} /></label>
                  <label className="skm-field">電話番号（任意）<input value={f.phone} type="tel" inputMode="tel" autoComplete="tel" placeholder="例 090-1234-5678" onChange={(e) => set('phone', e.target.value)} /></label>
                  <label className="skm-field">質問・ひとこと（任意）<textarea rows={3} value={f.message} placeholder="例 はじめてです。服装はどうしたらいいですか？" onChange={(e) => set('message', e.target.value)} /></label>
                  <p className="skm-fine">入力した内容は、スキマバイトの連絡と担当の割り当てにだけ使います。門配の日から1年たったら消します。</p>
                  {errs.length > 0 && <div className="skm-box skm-box-err">{errs.map((e) => <div key={e}>{e}</div>)}</div>}
                </section>
              )}

              {slots.length > 0 && (
                <div className="skm-bar">
                  <span className="skm-bar-n">{picked.length ? `${picked.length}回を選んでいます` : '回を選んでください'}</span>
                  <button className="skm-btn primary" disabled={!ready || busy} onClick={submit}>{busy ? '送っています…' : '応募する'}</button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
