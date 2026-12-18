'use client';

// 通知表（/tsuchihyo・送信ページ /t/…）の画面で共通に使う部品：データの読み込み、画像の縮小と切り抜き、評定の入力欄。
// 決まりと計算は lib/tsuchihyo/model.ts。

import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import {
  SUBJECTS, SUBJECT_KEYS, TERMS, parseRating, schoolYearOf, termOf,
  type Ratings, type SubjectKey, type Term, type TsuIntake, type TsuRecord, type TsuStudent,
} from '@/lib/tsuchihyo/model';
import { TSU_DEPTS } from '@/lib/tsuchihyo/access';

// ---- 失敗の理由 ------------------------------------------------------------

const REASONS: Record<string, string> = {
  not_configured: '成績管理の保存先（成績管理DB の Apps Script。環境変数 SEISEKI_SCRIPT_URL）が未設定です。管理者に伝えてください。',
  need_script_update: '成績管理DB の Apps Script（apps_script/seiseki.gs）が通知表に対応していません。管理者に、最新に貼り替えて出し直すよう伝えてください。',
  invalid_token: '成績管理の保存先の合言葉（SEISEKI_SCRIPT_TOKEN）が、Apps Script の TOKEN と合っていません。管理者に伝えてください。',
  folder_not_set: '通知表の画像を保存するフォルダが未設定です（Apps Script のスクリプト プロパティ TSUCHIHYO_FOLDER_ID）。管理者に伝えてください。',
  forbidden: `${TSU_DEPTS.join('・')}の職員だけが使えます。`,
  unauthorized: 'ログインが切れました。ページを読み込み直して、ログインし直してください。',
  upstream_error: 'スプレッドシートの読み書きに失敗しました。少し待ってからもう一度試してください。',
  network_error: '通信エラーが起きました。もう一度試してください。',
  timeout: 'スプレッドシートの応答が遅く、途中で止まりました。もう一度試してください。',
  bad_rating: '評定は 1〜5 の数字で入れてください。',
  no_rating: '評定が1つも入っていません。',
  bad_term: '年度・学期を選び直してください。',
  bad_image: '画像が大きすぎるか、読めない形式です。撮り直すか、別の写真で試してください。',
  student_not_found: 'この生徒が名簿に見つかりません。名簿（中等部名簿）に student_id つきで入っているか確かめてください。',
  intake_not_found: 'この受付が見つかりません（ほかの人が確定したかもしれません）。ページを読み込み直してください。',
  ai_not_configured: 'AI の設定（ANTHROPIC_API_KEY）がありません。評定を手で入れてください。',
  ai_busy: 'AI が混み合っています。少し待ってから「読み取る」をもう一度押すか、評定を手で入れてください。',
  ai_failed: 'AI で読み取れませんでした。もう一度試すか、評定を手で入れてください。',
  ai_refused: 'AI がこの画像を読み取れませんでした。評定を手で入れてください。',
  ai_no_result: 'AI が評定を見つけられませんでした。評定の表を囲み直すか、手で入れてください。',
  too_many: '短い時間に続けて送られました。少し待ってから、もう一度送ってください。',
  save_failed: '保存できませんでした。少し待ってから、もう一度送ってください。',
  closed: '受付は終わりました。校舎の先生に直接お渡しください。',
  bad_token: 'この URL は使えません。校舎から届いた案内の URL を、もう一度開いてください。',
};

export function tsuReason(reason: unknown): string {
  const r = String(reason ?? '');
  if (REASONS[r]) return REASONS[r];
  if (r.startsWith('roster_')) return `名簿（中等部名簿）を読めませんでした（${r.slice(7)}）。少し待ってからもう一度試してください。`;
  if (r.startsWith('db_open_failed')) return 'スプレッドシートを開けませんでした。管理者に伝えてください。';
  if (r.startsWith('image_save_failed')) return '画像を保存できませんでした（保存先のフォルダの権限を管理者に確かめてもらってください）。';
  return `うまくいきませんでした（${r || '不明'}）。`;
}

// ---- データの読み込み -------------------------------------------------------

export type TsuState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; students: TsuStudent[]; records: TsuRecord[]; intakes: TsuIntake[]; noId: number; backend: string; fetchedAt: string };

export function useTsuData() {
  const [state, setState] = useState<TsuState>({ status: 'loading' });
  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const res = await fetch('/api/tsuchihyo', { cache: 'no-store' });
      const j = await res.json().catch(() => null);
      if (!j?.ok) { setState({ status: 'error', message: tsuReason(j?.reason ?? (res.ok ? 'upstream_error' : `http_${res.status}`)) }); return; }
      setState({ status: 'ready', students: j.students ?? [], records: j.records ?? [], intakes: j.intakes ?? [], noId: Number(j.noId ?? 0), backend: String(j.backend ?? ''), fetchedAt: String(j.fetchedAt ?? '') });
    } catch {
      setState({ status: 'error', message: tsuReason('network_error') });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  /** 保存した行を、読み込み直さずに画面へ入れる。 */
  const putRecord = useCallback((rec: TsuRecord) => {
    setState((s) => s.status === 'ready' ? { ...s, records: [...s.records.filter((r) => r.id !== rec.id), rec] } : s);
  }, []);
  const dropRecord = useCallback((id: string) => {
    setState((s) => s.status === 'ready' ? { ...s, records: s.records.filter((r) => r.id !== id) } : s);
  }, []);
  const dropIntake = useCallback((id: string) => {
    setState((s) => s.status === 'ready' ? { ...s, intakes: s.intakes.filter((i) => i.id !== id) } : s);
  }, []);
  return { state, reload: load, putRecord, dropRecord, dropIntake };
}

export function TsuStateNote({ state, onRetry }: { state: TsuState; onRetry: () => void }) {
  if (state.status === 'loading') return <div className="ms-note"><p>読み込み中…（名簿と通知表をスプレッドシートから読むので数秒かかります）</p></div>;
  if (state.status === 'error') return (
    <div className="ms-note ms-note-err">
      <p>{state.message}</p>
      <button type="button" onClick={onRetry}>もう一度読み込む</button>
    </div>
  );
  return null;
}

// ---- 年度・学期 -------------------------------------------------------------

export function useYearTerm() {
  const now = new Date();
  const [year, setYear] = useState(() => schoolYearOf(now));
  const [term, setTerm] = useState<Term>(() => termOf(now));
  return { year, term, setYear, setTerm };
}

export function YearTermPick({ year, term, onYear, onTerm }: { year: number; term: Term; onYear: (y: number) => void; onTerm: (t: Term) => void }) {
  const base = schoolYearOf(new Date());
  const years = [base + 1, base, base - 1, base - 2].filter((y, i, a) => a.indexOf(y) === i);
  if (!years.includes(year)) years.push(year);
  return (
    <>
      <label className="ms-field"><span>年度</span>
        <select value={year} onChange={(e) => onYear(Number(e.target.value))}>
          {years.sort((a, b) => b - a).map((y) => <option key={y} value={y}>{y}年度</option>)}
        </select>
      </label>
      <label className="ms-field"><span>学期</span>
        <select value={term} onChange={(e) => onTerm(e.target.value as Term)}>
          {TERMS.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
    </>
  );
}

// ---- 画像：読み込み・縮小・切り抜き ---------------------------------------------

/** 切り抜きの範囲。画像の幅・高さに対する割合（0〜1）。 */
export type Rect = { x: number; y: number; w: number; h: number };
export const DEFAULT_RECT: Rect = { x: 0.06, y: 0.2, w: 0.88, h: 0.6 };

export async function loadImageFile(file: File): Promise<{ img: HTMLImageElement; url: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('この写真は読み込めませんでした。カメラで撮り直すか、JPEG・PNG の写真を選んでください。'));
      el.src = url;
    });
    return { img, url };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * 画像（の一部）を JPEG の base64 にする。長い辺を maxEdge までに縮め、maxBytes を超えるあいだは画質を下げる。
 * rect があればその範囲だけを切り抜く。
 */
export function toJpeg(img: HTMLImageElement, opts: { maxEdge: number; maxBytes: number; rect?: Rect }): string {
  const r = opts.rect ?? { x: 0, y: 0, w: 1, h: 1 };
  const sx = Math.round(img.naturalWidth * r.x);
  const sy = Math.round(img.naturalHeight * r.y);
  const sw = Math.max(1, Math.round(img.naturalWidth * r.w));
  const sh = Math.max(1, Math.round(img.naturalHeight * r.h));
  let edge = opts.maxEdge;
  for (let round = 0; round < 4; round++) {
    const scale = Math.min(1, edge / Math.max(sw, sh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('画像を処理できませんでした。');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    for (const q of [0.85, 0.7, 0.55]) {
      const b64 = canvas.toDataURL('image/jpeg', q).split(',')[1] ?? '';
      if (b64 && b64.length * 0.75 <= opts.maxBytes) return b64;
    }
    edge = Math.round(edge * 0.75);
  }
  throw new Error('画像が大きすぎます。少し離れて撮り直してください。');
}

type Drag = { mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'; px: number; py: number; start: Rect };
const MIN = 0.08;

function clamp(v: number, lo: number, hi: number): number { return Math.min(hi, Math.max(lo, v)); }

/** 写真の上に、動かせる枠を重ねる。枠の中が切り抜かれる（評定の表を囲んでもらう）。 */
export function CropBox({ src, rect, onRect }: { src: string; rect: Rect; onRect: (r: Rect) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);

  function down(e: RPointerEvent<HTMLElement>, mode: Drag['mode']) {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { mode, px: e.clientX, py: e.clientY, start: rect };
  }
  function move(e: RPointerEvent<HTMLElement>) {
    const d = drag.current;
    const el = box.current;
    if (!d || !el) return;
    const b = el.getBoundingClientRect();
    const dx = (e.clientX - d.px) / b.width;
    const dy = (e.clientY - d.py) / b.height;
    const s = d.start;
    let { x, y, w, h } = s;
    if (d.mode === 'move') {
      x = clamp(s.x + dx, 0, 1 - s.w);
      y = clamp(s.y + dy, 0, 1 - s.h);
    } else {
      const right = s.x + s.w;
      const bottom = s.y + s.h;
      if (d.mode === 'nw' || d.mode === 'sw') { x = clamp(s.x + dx, 0, right - MIN); w = right - x; }
      if (d.mode === 'ne' || d.mode === 'se') { w = clamp(s.w + dx, MIN, 1 - s.x); }
      if (d.mode === 'nw' || d.mode === 'ne') { y = clamp(s.y + dy, 0, bottom - MIN); h = bottom - y; }
      if (d.mode === 'sw' || d.mode === 'se') { h = clamp(s.h + dy, MIN, 1 - s.y); }
    }
    onRect({ x, y, w, h });
  }
  function up() { drag.current = null; }

  const pc = (v: number) => `${v * 100}%`;
  return (
    <div className="ts-crop" ref={box}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="通知表の写真" draggable={false} />
      <div
        className="ts-crop-rect" style={{ left: pc(rect.x), top: pc(rect.y), width: pc(rect.w), height: pc(rect.h) }}
        onPointerDown={(e) => down(e, 'move')} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      >
        {(['nw', 'ne', 'sw', 'se'] as const).map((m) => (
          <span key={m} className={`ts-crop-h ts-crop-${m}`} onPointerDown={(e) => down(e, m)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        ))}
      </div>
    </div>
  );
}

// ---- 評定の入力欄 -----------------------------------------------------------

/** 入力欄の中身（文字のまま持つ。保存のときに数にする）。 */
export type RatingText = Record<SubjectKey, string>;

export function toText(r: Ratings | null | undefined): RatingText {
  const o = {} as RatingText;
  for (const k of SUBJECT_KEYS) o[k] = r?.[k] == null ? '' : String(r[k]);
  return o;
}

export function hasBad(t: RatingText): boolean {
  return SUBJECT_KEYS.some((k) => parseRating(t[k]) === 'bad');
}

export function filledText(t: RatingText): number {
  return SUBJECT_KEYS.filter((k) => { const r = parseRating(t[k]); return r !== 'bad' && r != null; }).length;
}

/**
 * 9教科の評定を横に並べた入力欄。空欄は黄色、1〜5 以外は赤。
 * prev（前の学期の評定）があれば下に薄く出し、2以上違う教科に印を付ける（読み違いに気づけるように）。
 */
export function RatingInputs({ value, onChange, prev, disabled }: { value: RatingText; onChange: (t: RatingText) => void; prev?: Ratings | null; disabled?: boolean }) {
  return (
    <div className="ts-ratings">
      {SUBJECTS.map(({ key, name }) => {
        const r = parseRating(value[key]);
        const p = prev?.[key] ?? null;
        const far = r !== 'bad' && r != null && p != null && Math.abs(r - p) >= 2;
        const cls = r === 'bad' ? 'bad' : r == null ? 'empty' : far ? 'far' : '';
        return (
          <label key={key} className={`ts-rating ${cls}`}>
            <span>{name}</span>
            <input
              type="text" inputMode="numeric" maxLength={1} value={value[key]} disabled={disabled}
              onChange={(e) => onChange({ ...value, [key]: e.target.value.normalize('NFKC').trim().slice(0, 1) })}
              onFocus={(e) => e.target.select()}
              aria-label={`${name}の評定`}
            />
            {prev ? <small title="前の学期">{p ?? '–'}{far ? ' !' : ''}</small> : null}
          </label>
        );
      })}
    </div>
  );
}

export function imageUrl(fileId: string): string {
  return `/api/tsuchihyo/image?id=${encodeURIComponent(fileId)}`;
}
