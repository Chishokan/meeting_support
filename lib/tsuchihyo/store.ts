// 通知表（成績管理 /tsuchihyo）の保存・取得。サーバ専用（API ルートからだけ使う）。
// ★画面と API は、このファイルの公開 API（loadAll・saveRecords・deleteRecords・saveIntake・saveImage・loadImage）だけを使う。
//   保存先を変える（DB に移す）ときは、このファイルだけを直せばよい。
//
// 保存先は成績管理（模試）と同じ：
//   1. 成績管理専用の Apps Script（SEISEKI_SCRIPT_URL / SEISEKI_SCRIPT_TOKEN）… apps_script/seiseki.gs
//      成績管理DB の「通知表」「通知表受付」タブ。元画像は Apps Script のスクリプト プロパティ TSUCHIHYO_FOLDER_ID のフォルダ（限定共有）
//   2. 手元の開発だけ：.data/tsuchihyo.json（画像は .data/tsuchihyo-img/。git には入れない）
//
// ★氏名は「通知表」タブに持たない（student_id で名簿と結ぶ）。「通知表受付」にだけ、送った人が入れた名前がある。

import { promises as fs } from 'fs';
import path from 'path';
import {
  SUBJECT_KEYS, SUBJECT_NAMES, SOURCES, emptyRatings, isTerm, looseRatings, parseRating, recordId,
  type IntakeStatus, type Ratings, type Source, type Term, type TsuIntake, type TsuRecord,
} from './model';

export type Fail = { ok: false; reason: string };
export type TsuData = { records: TsuRecord[]; intakes: TsuIntake[]; fetchedAt: string; backend: 'sheet' | 'local' };

export function nowJp(): string {
  const parts = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${g('year')}/${g('month')}/${g('day')} ${g('hour')}:${g('minute')}`;
}

function useLocal(): boolean {
  return !process.env.SEISEKI_SCRIPT_URL && process.env.NODE_ENV !== 'production';
}

type Gas = Record<string, unknown> & { ok?: boolean; reason?: string; saved?: string };

async function callGas(payload: Record<string, unknown>): Promise<Gas> {
  const url = process.env.SEISEKI_SCRIPT_URL;
  if (!url) return { ok: false, reason: 'not_configured' };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 50_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: process.env.SEISEKI_SCRIPT_TOKEN || '', ...payload }),
      cache: 'no-store',
      signal: ctl.signal,
    });
    const j = (await res.json().catch(() => null)) as Gas | null;
    if (!res.ok || !j) return { ok: false, reason: 'upstream_error' };
    if (j.reason === 'invalid_token') return { ok: false, reason: 'invalid_token' };
    // 通知表の処理が無い古い seiseki.gs・別の Apps Script を指しているときは、保存の印（saved:'tsuchihyo…'）が無い。
    // ★Apps Script は失敗しても HTTP 200 を返すので、成功は返事の中身（ok と保存の印）で決める。
    if (j.reason === 'unknown_action' || (j.ok && !String(j.saved ?? '').startsWith('tsuchihyo'))) return { ok: false, reason: 'need_script_update' };
    return j;
  } catch {
    return { ok: false, reason: ctl.signal.aborted ? 'timeout' : 'network_error' };
  } finally {
    clearTimeout(timer);
  }
}

// ---- シートの行 ⇄ 型 -------------------------------------------------------

function ratingsFromSheet(o: Record<string, unknown>): Ratings {
  const r = emptyRatings();
  for (const k of SUBJECT_KEYS) {
    const v = parseRating(o[SUBJECT_NAMES[k]]);
    r[k] = v === 'bad' ? null : v;
  }
  return r;
}

export function recordFromSheet(o: Record<string, unknown>): TsuRecord | null {
  const term = String(o['学期'] ?? '');
  const year = Number(o['年度']);
  const studentId = String(o['student_id'] ?? '').trim();
  if (!isTerm(term) || !Number.isInteger(year) || !studentId) return null;
  const src = String(o['入力'] ?? '');
  return {
    id: String(o['ID'] ?? '') || recordId(year, term, studentId),
    year, term, studentId,
    dept: String(o['部門'] ?? ''), campus: String(o['校舎'] ?? ''), grade: String(o['学年'] ?? ''),
    ratings: ratingsFromSheet(o),
    fileId: String(o['画像'] ?? ''),
    source: (SOURCES as readonly string[]).includes(src) ? (src as Source) : '手入力',
    createdAt: String(o['作成日時'] ?? ''), createdBy: String(o['作成者'] ?? ''),
    updatedAt: String(o['更新日時'] ?? ''), updatedBy: String(o['更新者'] ?? ''),
  };
}

export type RecordInput = Pick<TsuRecord, 'year' | 'term' | 'studentId' | 'dept' | 'campus' | 'grade' | 'ratings' | 'fileId' | 'source'>;

function recordToSheet(r: RecordInput): Record<string, string> {
  const o: Record<string, string> = {
    ID: recordId(r.year, r.term, r.studentId), 年度: String(r.year), 学期: r.term, student_id: r.studentId,
    部門: r.dept, 校舎: r.campus, 学年: r.grade, 画像: r.fileId, 入力: r.source,
  };
  for (const k of SUBJECT_KEYS) o[SUBJECT_NAMES[k]] = r.ratings[k] == null ? '' : String(r.ratings[k]);
  return o;
}

export function intakeFromSheet(o: Record<string, unknown>): TsuIntake | null {
  const id = String(o['ID'] ?? '').trim();
  const term = String(o['学期'] ?? '');
  const year = Number(o['年度']);
  if (!id || !isTerm(term) || !Number.isInteger(year)) return null;
  let ratings: Ratings | null = null;
  try {
    const raw = String(o['読み取り'] ?? '');
    if (raw) ratings = looseRatings(JSON.parse(raw));
  } catch { ratings = null; }
  const st = String(o['状態'] ?? '');
  return {
    id, at: String(o['受付日時'] ?? ''), year, term,
    campus: String(o['校舎'] ?? ''), grade: String(o['学年'] ?? ''), name: String(o['氏名'] ?? ''),
    fileId: String(o['画像'] ?? ''), ratings,
    status: st === '済' || st === '取消' ? st : '確認待ち',
    updatedAt: String(o['更新日時'] ?? ''), updatedBy: String(o['更新者'] ?? ''),
  };
}

export type IntakeInput = Pick<TsuIntake, 'id' | 'year' | 'term' | 'campus' | 'grade' | 'name' | 'fileId' | 'ratings'>;

function intakeToSheet(i: IntakeInput, at: string): Record<string, string> {
  return {
    ID: i.id, 受付日時: at, 年度: String(i.year), 学期: i.term, 校舎: i.campus, 学年: i.grade, 氏名: i.name,
    画像: i.fileId, 読み取り: i.ratings ? JSON.stringify(i.ratings) : '', 状態: '確認待ち',
  };
}

// ---- 開発用ローカル保存 ---------------------------------------------------

const LOCAL_FILE = path.join(process.cwd(), '.data', 'tsuchihyo.json');
const LOCAL_IMG = path.join(process.cwd(), '.data', 'tsuchihyo-img');
type LocalDb = { records: (TsuRecord & { deleted?: boolean })[]; intakes: TsuIntake[] };

async function readLocal(): Promise<LocalDb> {
  try {
    const j = JSON.parse(await fs.readFile(LOCAL_FILE, 'utf8')) as Partial<LocalDb>;
    return { records: Array.isArray(j.records) ? j.records : [], intakes: Array.isArray(j.intakes) ? j.intakes : [] };
  } catch {
    return { records: [], intakes: [] };
  }
}

async function writeLocal(db: LocalDb): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_FILE), { recursive: true });
  await fs.writeFile(LOCAL_FILE, JSON.stringify(db, null, 2), 'utf8');
}

// ---- 公開 API ------------------------------------------------------------

/** 通知表の行（消していないもの）と、受付（確認待ち・済・取消のすべて）。 */
export async function loadAll(): Promise<({ ok: true } & TsuData) | Fail> {
  if (useLocal()) {
    const db = await readLocal();
    return { ok: true, records: db.records.filter((r) => !r.deleted).map(({ deleted: _d, ...r }) => r), intakes: db.intakes, fetchedAt: nowJp(), backend: 'local' };
  }
  const j = await callGas({ action: 'listTsuchihyo' });
  if (!j.ok || !Array.isArray(j.records) || !Array.isArray(j.intakes)) return { ok: false, reason: j.reason || 'upstream_error' };
  return {
    ok: true,
    records: (j.records as Record<string, unknown>[]).map(recordFromSheet).filter((r): r is TsuRecord => !!r),
    intakes: (j.intakes as Record<string, unknown>[]).map(intakeFromSheet).filter((i): i is TsuIntake => !!i),
    fetchedAt: String(j.fetchedAt ?? nowJp()), backend: 'sheet',
  };
}

/** 通知表の行を保存する。同じ「年度＋学期＋student_id」があれば上書き（消した行は戻す）。保存後の行を返す。 */
export async function saveRecords(rows: RecordInput[], user: string): Promise<{ ok: true; items: TsuRecord[] } | Fail> {
  const ts = nowJp();
  if (useLocal()) {
    const db = await readLocal();
    const items: TsuRecord[] = [];
    for (const r of rows) {
      const id = recordId(r.year, r.term, r.studentId);
      const i = db.records.findIndex((x) => x.id === id);
      const cur = i === -1 ? null : db.records[i];
      const next: TsuRecord = {
        ...r, id, fileId: r.fileId || cur?.fileId || '',
        createdAt: cur?.createdAt || ts, createdBy: cur?.createdBy || user, updatedAt: ts, updatedBy: user,
      };
      if (i === -1) db.records.push(next); else db.records[i] = next;
      items.push(next);
    }
    await writeLocal(db);
    return { ok: true, items };
  }
  const j = await callGas({ action: 'saveTsuchihyo', user, rows: rows.map(recordToSheet) });
  if (!j.ok || !Array.isArray(j.items)) return { ok: false, reason: j.reason || 'upstream_error' };
  const items = (j.items as Record<string, unknown>[]).map(recordFromSheet).filter((r): r is TsuRecord => !!r);
  if (items.length !== rows.length) return { ok: false, reason: 'upstream_error' };
  return { ok: true, items };
}

export async function deleteRecords(ids: string[], user: string): Promise<{ ok: true } | Fail> {
  if (useLocal()) {
    const db = await readLocal();
    for (const r of db.records) if (ids.includes(r.id)) { r.deleted = true; r.updatedAt = nowJp(); r.updatedBy = user; }
    await writeLocal(db);
    return { ok: true };
  }
  const j = await callGas({ action: 'deleteTsuchihyo', ids, user });
  return j.ok ? { ok: true } : { ok: false, reason: j.reason || 'upstream_error' };
}

/** 送信ページからの受付を1件足す。 */
export async function addIntake(input: IntakeInput): Promise<{ ok: true } | Fail> {
  const ts = nowJp();
  if (useLocal()) {
    const db = await readLocal();
    db.intakes.push({ ...input, at: ts, status: '確認待ち', updatedAt: '', updatedBy: '' });
    await writeLocal(db);
    return { ok: true };
  }
  const j = await callGas({ action: 'addTsuchihyoIntake', row: intakeToSheet(input, ts) });
  return j.ok ? { ok: true } : { ok: false, reason: j.reason || 'upstream_error' };
}

/** 受付の状態を変える（確定したら「済」、まちがい・二重の送信は「取消」）。 */
export async function setIntakeStatus(ids: string[], status: IntakeStatus, user: string): Promise<{ ok: true } | Fail> {
  if (useLocal()) {
    const db = await readLocal();
    for (const i of db.intakes) if (ids.includes(i.id)) { i.status = status; i.updatedAt = nowJp(); i.updatedBy = user; }
    await writeLocal(db);
    return { ok: true };
  }
  const j = await callGas({ action: 'setTsuchihyoIntake', ids, status, user });
  return j.ok ? { ok: true } : { ok: false, reason: j.reason || 'upstream_error' };
}

/** 元画像を保存して、ファイルID を返す。name は拡張子つきのファイル名（氏名は入れない）。 */
export async function saveImage(name: string, base64: string, mimeType: string): Promise<{ ok: true; fileId: string } | Fail> {
  if (useLocal()) {
    await fs.mkdir(LOCAL_IMG, { recursive: true });
    const id = name.replace(/[^\w.-]/g, '_');
    await fs.writeFile(path.join(LOCAL_IMG, id), Buffer.from(base64, 'base64'));
    return { ok: true, fileId: `local:${id}` };
  }
  const j = await callGas({ action: 'saveTsuchihyoImage', name, base64, mimeType });
  const fileId = String(j.fileId ?? '');
  if (!j.ok || !fileId) return { ok: false, reason: j.reason || 'upstream_error' };
  return { ok: true, fileId };
}

/** 元画像を読む（職員の確認画面で見せる）。 */
export async function loadImage(fileId: string): Promise<{ ok: true; base64: string; mimeType: string } | Fail> {
  if (useLocal()) {
    if (!fileId.startsWith('local:')) return { ok: false, reason: 'not_found' };
    try {
      const buf = await fs.readFile(path.join(LOCAL_IMG, fileId.slice(6).replace(/[^\w.-]/g, '_')));
      return { ok: true, base64: buf.toString('base64'), mimeType: 'image/jpeg' };
    } catch {
      return { ok: false, reason: 'not_found' };
    }
  }
  const j = await callGas({ action: 'getTsuchihyoImage', fileId });
  if (!j.ok || typeof j.base64 !== 'string') return { ok: false, reason: j.reason || 'upstream_error' };
  return { ok: true, base64: j.base64, mimeType: String(j.mimeType || 'image/jpeg') };
}
