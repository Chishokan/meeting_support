'use client';

// 通知表の送信ページ（/t。合言葉を入れているときは /t/<合言葉>）。生徒・保護者がスマホで開き、校舎・学年・名前を入れて、通知表の写真を送る。ログイン不要。
// ★AI に送るのは、枠で囲んだ「評定の表」だけ（氏名の欄は枠の外に出してもらう）。写真の全体は限定共有フォルダに保存し、職員だけが見る。
// ★読み取り結果・ほかの生徒の名前は、この画面には何も返ってこない。

import { useEffect, useRef, useState } from 'react';
import { CAMPUS_NAMES, campusInfo } from '@/lib/moshi/model';
import { GRADES } from '@/lib/tsuchihyo/model';
import { CropBox, DEFAULT_RECT, loadImageFile, toJpeg, tsuReason, type Rect } from './TsuchihyoShared';

type Step = 'form' | 'sending' | 'done';

export default function TsuchihyoSendUI({ token }: { token: string }) {
  const [campus, setCampus] = useState('');
  const [grade, setGrade] = useState('');
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState<{ img: HTMLImageElement; url: string } | null>(null);
  const [rect, setRect] = useState<Rect>(DEFAULT_RECT);
  const [step, setStep] = useState<Step>('form');
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  async function pick(f: File | undefined) {
    if (!f) return;
    setError('');
    try {
      const p = await loadImageFile(f);
      setPhoto(p);
      setRect(DEFAULT_RECT);
    } catch (err) {
      setError(err instanceof Error ? err.message : '写真を読み込めませんでした。');
    }
    if (fileRef.current) fileRef.current.value = '';
  }

  const ready = !!campus && !!grade && !!name.trim() && !!photo;

  async function send() {
    if (!ready || !photo) return;
    setError('');
    setStep('sending');
    try {
      const crop = toJpeg(photo.img, { maxEdge: 1600, maxBytes: 850_000, rect });
      const full = toJpeg(photo.img, { maxEdge: 1600, maxBytes: 1_400_000 });
      const res = await fetch('/api/tsuchihyo/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, campus, grade, name: name.trim(), crop, full }),
      });
      const j = await res.json().catch(() => null);
      if (!j?.ok) { setError(tsuReason(j?.reason ?? 'network_error')); setStep('form'); return; }
      setStep('done');
    } catch (err) {
      setError(err instanceof Error && err.message.startsWith('画像') ? err.message : tsuReason('network_error'));
      setStep('form');
    }
  }

  if (step === 'done') return (
    <div className="ts-send">
      <h1>送信しました</h1>
      <p>通知表の写真を受け付けました。ありがとうございました。</p>
      <p className="ts-send-fine">このページは閉じてかまいません。兄弟姉妹の分を続けて送るときは、下のボタンを押してください。</p>
      <button type="button" className="ts-send-btn sub" onClick={() => { setPhoto(null); setName(''); setGrade(''); setStep('form'); }}>ほかの人の分を送る</button>
    </div>
  );

  return (
    <div className="ts-send">
      <h1>通知表の提出</h1>
      <p>通知表の写真を撮って送ってください。1分ほどで終わります。</p>

      <label className="ts-send-field"><span>1. 校舎</span>
        <select value={campus} onChange={(e) => setCampus(e.target.value)}>
          <option value="">選んでください</option>
          {CAMPUS_NAMES.map((c) => <option key={c} value={c}>{campusInfo(c)?.label ?? c}</option>)}
        </select>
      </label>
      <label className="ts-send-field"><span>2. 学年</span>
        <select value={grade} onChange={(e) => setGrade(e.target.value)}>
          <option value="">選んでください</option>
          {GRADES.map((g) => <option key={g} value={g}>{g.replace('中', '中学')}年</option>)}
        </select>
      </label>
      <label className="ts-send-field"><span>3. 生徒の名前（フルネーム）</span>
        <input type="text" value={name} maxLength={40} autoComplete="off" placeholder="例：智翔 太郎" onChange={(e) => setName(e.target.value)} />
      </label>

      <div className="ts-send-field">
        <span>4. 通知表の写真</span>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void pick(e.target.files?.[0])} />
        {!photo ? (
          <>
            <button type="button" className="ts-send-btn sub" onClick={() => fileRef.current?.click()}>カメラで撮る・写真を選ぶ</button>
            <p className="ts-send-fine">明るいところで、教科と評定（1〜5の数字）の表がはっきり写るように撮ってください。</p>
          </>
        ) : (
          <>
            <p className="ts-send-guide">青い枠を動かして、<b>教科と評定の表だけ</b>を囲んでください（名前の欄は枠の外に）。角を引くと大きさが変わります。</p>
            <CropBox src={photo.url} rect={rect} onRect={setRect} />
            <button type="button" className="ts-send-link" onClick={() => fileRef.current?.click()}>撮り直す</button>
          </>
        )}
      </div>

      {error ? <p className="ts-send-err" role="alert">{error}</p> : null}
      <button type="button" className="ts-send-btn" disabled={!ready || step === 'sending'} onClick={() => void send()}>
        {step === 'sending' ? '送信中…（そのままお待ちください）' : '送信する'}
      </button>
      <p className="ts-send-fine">送られた写真は、成績の確認と学習の計画のためだけに使います。</p>
    </div>
  );
}
