'use client';

// 通知表の取り込み（/tsuchihyo/import）。
//   1) 生徒・保護者が送信ページ（/t/…）から送った分（確認待ち）を、元の写真を見ながら確かめて確定する
//   2) 職員が手元の写真をまとめて取り込む（紙で持ってきた通知表を撮ったとき）
// どちらも「名簿から生徒を選ぶ → 9教科の評定を確かめる → 確定」で、成績管理DB の「通知表」に1人1行で入る（同じ学期は上書き）。
// ★AI に送るのは、枠で囲んだ「評定の表」だけ（氏名は送らない）。生徒は名簿から職員が選ぶ。

import { useEffect, useMemo, useRef, useState } from 'react';
import { normName } from '@/lib/eventList/model';
import {
  cleanRatings, findRecord, matchStudents, prevRecord,
  type Ratings, type Source, type Term, type TsuIntake, type TsuRecord, type TsuStudent,
} from '@/lib/tsuchihyo/model';
import { PageHead } from './MoshiShared';
import {
  CropBox, DEFAULT_RECT, RatingInputs, TsuStateNote, YearTermPick, filledText, hasBad, imageUrl, loadImageFile, toJpeg, toText, tsuReason, useTsuData, useYearTerm,
  type RatingText, type Rect,
} from './TsuchihyoShared';

const NO_CANDIDATES: TsuStudent[] = [];

type SaveArgs = { year: number; term: Term; studentId: string; ratings: Ratings; source: Source; image?: string; intakeId?: string };

async function postRecord(a: SaveArgs): Promise<{ ok: true; item: TsuRecord; intakeLeft?: boolean } | { ok: false; reason: string }> {
  try {
    const res = await fetch('/api/tsuchihyo/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(a) });
    const j = await res.json().catch(() => null);
    if (!j?.ok || !j.item) return { ok: false, reason: String(j?.reason ?? (res.status === 413 ? 'bad_image' : 'upstream_error')) };
    return j;
  } catch {
    return { ok: false, reason: 'network_error' };
  }
}

// ---- 確認のカード（写真を見ながら、生徒を選び、評定を直して確定） -----------------------

function ConfirmCard({
  title, sub, photo, students, candidates, sure, hint, year, term, records, initial, note, discardLabel, onSave, onDiscard,
}: {
  title: string; sub: string; photo: string;
  students: TsuStudent[]; candidates: TsuStudent[]; sure: boolean;
  hint: boolean; // 送った人が入れた名前で名簿を当てたとき（当たらない・複数あるときに知らせる）
  year: number; term: Term; records: TsuRecord[];
  initial: Ratings | null; note: string; discardLabel: string;
  onSave: (studentId: string, ratings: Ratings) => Promise<string>; // 失敗したら理由の文、成功なら ''
  onDiscard: () => void | Promise<void>;
}) {
  const [studentId, setStudentId] = useState(sure && candidates[0] ? candidates[0].studentId : '');
  const [filter, setFilter] = useState('');
  const [text, setText] = useState<RatingText>(() => toText(initial));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [zoom, setZoom] = useState(false);

  const candIds = useMemo(() => new Set(candidates.map((c) => c.studentId)), [candidates]);
  const others = useMemo(() => {
    const k = normName(filter);
    return students.filter((st) => !candIds.has(st.studentId) && (!k || normName(st.name).includes(k)));
  }, [students, candIds, filter]);

  const exists = studentId ? findRecord(records, year, term, studentId) : undefined;
  const prev = studentId ? prevRecord(records, year, term, studentId)?.ratings ?? null : null;
  const bad = hasBad(text);
  const filled = filledText(text);
  const label = (st: TsuStudent) => `${st.name}（${st.campus}・${st.grade}${st.school ? `・${st.school}` : ''}）`;

  async function save() {
    const c = cleanRatings(text);
    if (!c.ok || !studentId) return;
    setBusy(true);
    setMsg('');
    const err = await onSave(studentId, c.value);
    if (err) { setMsg(err); setBusy(false); }
  }

  return (
    <div className="ts-card">
      <div className="ts-card-photo">
        <button type="button" className="ts-photo-btn" onClick={() => setZoom(true)} title="押すと大きく表示">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="通知表の写真" loading="lazy" />
        </button>
        <p className="ms-fine">写真を押すと大きく表示します。</p>
      </div>
      <div className="ts-card-form">
        <p className="ts-card-title">{title}</p>
        <p className="ms-fine">{sub}</p>

        <div className="ms-field-row">
          <label className="ms-field grow"><span>生徒（名簿から選ぶ）</span>
            <select value={studentId} onChange={(e) => setStudentId(e.target.value)} disabled={busy}>
              <option value="">選んでください</option>
              {candidates.length ? <optgroup label="候補">{candidates.map((st) => <option key={st.studentId} value={st.studentId}>{label(st)}</option>)}</optgroup> : null}
              <optgroup label={filter ? '絞り込んだ生徒' : 'そのほかの生徒'}>
                {others.map((st) => <option key={st.studentId} value={st.studentId}>{label(st)}</option>)}
              </optgroup>
            </select>
          </label>
          <label className="ms-field"><span>名前で絞る</span>
            <input type="text" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="姓・名の一部" disabled={busy} />
          </label>
        </div>
        {!hint ? null : !candidates.length ? <p className="ts-warn">名簿に同じ名前の生徒が見つかりません。写真の名前を見て、生徒を選んでください。</p>
          : !sure ? <p className="ts-warn">同じ名前の候補が複数あります。写真を見て選んでください。</p> : null}

        <RatingInputs value={text} onChange={setText} prev={prev} disabled={busy} />
        {note ? <p className="ts-warn">{note}</p> : null}
        {bad ? <p className="ts-warn">赤い欄は 1〜5 の数字に直してください。</p> : null}
        {!bad && filled < 9 ? <p className="ms-fine">黄色の欄は空です。通知表に評定が無い教科は、空のままで保存できます。</p> : null}
        {prev ? <p className="ms-fine">評定の下の小さい数字は前の学期です。2以上違う教科には「!」が付きます（読み違いでないか写真で確かめてください）。</p> : null}
        {exists ? <p className="ts-warn">この生徒の {year}年度 {term} は入力済みです（{exists.updatedAt} {exists.updatedBy}）。確定すると上書きします。</p> : null}

        <div className="ms-actions">
          <button type="button" className="ms-btn" disabled={busy || !studentId || bad || filled === 0} onClick={() => void save()}>
            {busy ? '保存中…' : exists ? '上書きして確定' : '確定'}
          </button>
          <button type="button" className="ms-btn ms-btn-sub" disabled={busy} onClick={() => void onDiscard()}>{discardLabel}</button>
          {msg ? <span className="ts-err" role="alert">{msg}</span> : null}
        </div>
      </div>
      {zoom ? (
        <div className="ts-zoom" onClick={() => setZoom(false)} role="dialog" aria-label="通知表の写真（大きく表示）">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="通知表の写真（大きく表示）" />
          <button type="button" className="ms-btn">閉じる</button>
        </div>
      ) : null}
    </div>
  );
}

// ---- 職員の取り込み（手元の写真） ------------------------------------------------

type Upload = {
  id: string; fileName: string; url: string; img: HTMLImageElement;
  rect: Rect; stage: 'crop' | 'reading' | 'ready';
  ratings: Ratings | null; note: string; error: string;
};

function UploadItem({ item, onRect, onRead, onRemove, children }: {
  item: Upload; onRect: (r: Rect) => void; onRead: () => void; onRemove: () => void; children: React.ReactNode;
}) {
  if (item.stage === 'ready') return <>{children}</>;
  return (
    <div className="ts-card">
      <div className="ts-card-photo wide">
        <CropBox src={item.url} rect={item.rect} onRect={onRect} />
      </div>
      <div className="ts-card-form">
        <p className="ts-card-title">{item.fileName}</p>
        <p className="ms-fine">青い枠を動かして、<b>教科と評定の表だけ</b>を囲んでください（名前の欄は枠の外に）。AI には枠の中だけを送ります。</p>
        <div className="ms-actions">
          <button type="button" className="ms-btn" disabled={item.stage === 'reading'} onClick={onRead}>{item.stage === 'reading' ? '読み取り中…' : 'この範囲で読み取る'}</button>
          <button type="button" className="ms-btn ms-btn-sub" disabled={item.stage === 'reading'} onClick={onRemove}>外す</button>
        </div>
        {item.error ? <p className="ts-err" role="alert">{item.error}</p> : null}
      </div>
    </div>
  );
}

// ---- 画面 -----------------------------------------------------------------

export default function TsuchihyoImportUI({ name }: { name: string }) {
  const { state, reload, putRecord, dropIntake } = useTsuData();
  const { year, term, setYear, setTerm } = useYearTerm();
  const [campus, setCampus] = useState('');
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [notice, setNotice] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadsRef = useRef<Upload[]>([]);
  uploadsRef.current = uploads;
  useEffect(() => () => { uploadsRef.current.forEach((u) => URL.revokeObjectURL(u.url)); }, []);

  const students = state.status === 'ready' ? state.students : [];
  const records = state.status === 'ready' ? state.records : [];
  const intakes = state.status === 'ready' ? state.intakes : [];
  const campuses = useMemo(() => [...new Set(students.map((st) => st.campus))], [students]);
  const shownIntakes = useMemo(
    () => intakes.filter((i) => i.year === year && i.term === term && (!campus || i.campus === campus)),
    [intakes, year, term, campus],
  );
  const otherTermCount = intakes.length - intakes.filter((i) => i.year === year && i.term === term).length;
  const pool = useMemo(() => (campus ? students.filter((st) => st.campus === campus) : students), [students, campus]);

  function patch(id: string, p: Partial<Upload>) {
    setUploads((list) => list.map((u) => (u.id === id ? { ...u, ...p } : u)));
  }
  function remove(id: string) {
    setUploads((list) => {
      const u = list.find((x) => x.id === id);
      if (u) URL.revokeObjectURL(u.url);
      return list.filter((x) => x.id !== id);
    });
  }

  async function addFiles(files: FileList | null) {
    const list = Array.from(files ?? []);
    if (fileRef.current) fileRef.current.value = '';
    setNotice('');
    const failed: string[] = [];
    for (const f of list) {
      try {
        const p = await loadImageFile(f);
        setUploads((cur) => [...cur, {
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, fileName: f.name, url: p.url, img: p.img,
          rect: DEFAULT_RECT, stage: 'crop', ratings: null, note: '', error: '',
        }]);
      } catch {
        failed.push(f.name);
      }
    }
    if (failed.length) setNotice(`読み込めなかった写真：${failed.join('、')}（JPEG・PNG の写真を選んでください。PDF は写真に撮り直してください）`);
  }

  async function read(u: Upload) {
    patch(u.id, { stage: 'reading', error: '' });
    try {
      const image = toJpeg(u.img, { maxEdge: 1800, maxBytes: 2_000_000, rect: u.rect });
      const res = await fetch('/api/tsuchihyo/extract', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image }) });
      const j = await res.json().catch(() => null);
      // 読み取れなくても先へ進める（写真を見ながら手で入れられる）
      if (!j?.ok) { patch(u.id, { stage: 'ready', ratings: null, note: tsuReason(j?.reason ?? 'ai_failed') }); return; }
      patch(u.id, { stage: 'ready', ratings: j.ratings as Ratings, note: String(j.note ?? '') });
    } catch (err) {
      patch(u.id, { stage: 'crop', error: err instanceof Error && err.message.startsWith('画像') ? err.message : tsuReason('network_error') });
    }
  }

  async function saveUpload(u: Upload, studentId: string, ratings: Ratings): Promise<string> {
    let image: string;
    try { image = toJpeg(u.img, { maxEdge: 1600, maxBytes: 1_800_000 }); } catch (err) { return err instanceof Error ? err.message : tsuReason('bad_image'); }
    const r = await postRecord({ year, term, studentId, ratings, source: '読み取り', image });
    if (!r.ok) return tsuReason(r.reason);
    putRecord(r.item);
    remove(u.id);
    return '';
  }

  async function saveIntake(i: TsuIntake, studentId: string, ratings: Ratings): Promise<string> {
    const r = await postRecord({ year: i.year, term: i.term, studentId, ratings, source: '生徒送信', intakeId: i.id });
    if (!r.ok) return tsuReason(r.reason);
    putRecord(r.item);
    dropIntake(i.id);
    if (r.intakeLeft) setNotice('評定は保存しましたが、受付の印を「済」にできませんでした。読み込み直して同じ受付が残っていたら「取り消す」を押してください。');
    return '';
  }

  async function cancelIntake(i: TsuIntake) {
    if (!window.confirm(`${i.name} さんの受付を取り消します（まちがい・二重の送信のとき）。よろしいですか？`)) return;
    try {
      const res = await fetch('/api/tsuchihyo/records', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ intakeIds: [i.id] }) });
      const j = await res.json().catch(() => null);
      if (!j?.ok) { setNotice(tsuReason(j?.reason ?? 'upstream_error')); return; }
      dropIntake(i.id);
    } catch {
      setNotice(tsuReason('network_error'));
    }
  }

  return (
    <div className="ms">
      <PageHead title="通知表｜取り込み" desc="生徒・保護者が送った通知表を確かめて確定します。手元の写真の取り込みもここで行います。" name={name} />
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
              <div className="ms-field"><span>&nbsp;</span><button type="button" className="ms-btn ms-btn-sub" onClick={() => void reload()}>読み込み直す</button></div>
            </div>
            {state.noId > 0 ? <p className="ms-notice warn">名簿に student_id の無い生徒が {state.noId} 人います。その生徒は選べません（名簿に student_id を入れてください）。</p> : null}
            {notice ? <p className="ms-notice warn" role="status">{notice}</p> : null}

            <section className="ts-sec">
              <h2 className="ms-h2">生徒・保護者から届いた分（確認待ち {shownIntakes.length} 件）</h2>
              {otherTermCount > 0 ? <p className="ms-fine">ほかの年度・学期の確認待ちが {otherTermCount} 件あります（上の年度・学期を切り替えると出ます）。</p> : null}
              {!shownIntakes.length ? <p className="ms-note">確認待ちはありません。</p> : null}
              {shownIntakes.map((i) => {
                const m = matchStudents(i.name, i.campus, i.grade, students, normName);
                return (
                  <ConfirmCard
                    key={i.id}
                    title={`${i.name} さん（${i.campus}・${i.grade}）`}
                    sub={`受付 ${i.at}｜送った人が入れた名前・校舎・学年です。写真の名前と合っているか確かめてください。`}
                    photo={imageUrl(i.fileId)}
                    students={students} candidates={m.list} sure={m.sure} hint
                    year={i.year} term={i.term} records={records}
                    initial={i.ratings} note={i.ratings ? '' : 'AI で読み取れませんでした。写真を見て評定を入れてください。'}
                    discardLabel="取り消す"
                    onSave={(sid, r) => saveIntake(i, sid, r)}
                    onDiscard={() => cancelIntake(i)}
                  />
                );
              })}
            </section>

            <section className="ts-sec">
              <h2 className="ms-h2">手元の写真を取り込む</h2>
              <p className="ms-fine">紙で持ってきた通知表を撮った写真などを、まとめて選べます。{year}年度 {term} として保存します。</p>
              <div className="ms-actions">
                <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void addFiles(e.target.files)} />
                <button type="button" className="ms-btn" onClick={() => fileRef.current?.click()}>写真を選ぶ（複数可）</button>
                {uploads.length ? <span className="ms-msg">{uploads.length} 件</span> : null}
              </div>
              {uploads.map((u) => (
                <UploadItem key={u.id} item={u} onRect={(r) => patch(u.id, { rect: r })} onRead={() => void read(u)} onRemove={() => remove(u.id)}>
                  <ConfirmCard
                    title={u.fileName} sub="写真の名前を見て、名簿から生徒を選んでください。"
                    photo={u.url}
                    students={pool} candidates={NO_CANDIDATES} sure={false} hint={false}
                    year={year} term={term} records={records}
                    initial={u.ratings} note={u.note}
                    discardLabel="外す"
                    onSave={(sid, r) => saveUpload(u, sid, r)}
                    onDiscard={() => remove(u.id)}
                  />
                </UploadItem>
              ))}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
