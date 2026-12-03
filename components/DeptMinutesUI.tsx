'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { SEGMENT_SECONDS, fmtDuration, splitAudioFile } from '@/lib/audioChunk';
import { templateOutline } from '@/lib/deptMinutesTemplate';
import { extractDecisions, extractMinutes, extractSection, summarizeSection } from '@/lib/deptMinutesParse';
import MinutesDetail from '@/components/MinutesDetail';
import PreshareDetail from '@/components/PreshareDetail';
import PreshareList from '@/components/PreshareList';
import ZoomButtons from '@/components/ZoomButtons';
import ZoomMinutesBox from '@/components/ZoomMinutesBox';
import AttendeePicker from '@/components/AttendeePicker';
import { STAFF } from '@/lib/core/staff';
import { splitAttendees } from '@/lib/attendees';
import { zoomErrorText } from '@/lib/zoom/link';
import { formatSchedule, parseSchedule, splitSchedule } from '@/lib/zoom/schedule';
import {
  DRAFT_KEY as STORE_KEY,
  draftForNext,
  draftFromPreshare,
  draftFromRow,
  type MinutesDraft,
} from '@/lib/deptMinutesDraft';
import {
  localDay,
  metaKey,
  missingForPreshare,
  upcomingPreshares,
  type PreshareMeta,
  type PreshareRow,
} from '@/lib/deptMinutesPreshare';
import type { DecisionRow, MinutesRow } from '@/app/api/dept-minutes/list/route';
import type { AgendaCandidate } from '@/app/api/dept-minutes/agenda/route';
import { agendaLine, mergeAddedAgenda } from '@/lib/chishokanAi/meetingRecords';

// 録音は1区間ずつ独立したファイルにして、会議中から順に文字起こししていく。
// 会議が終わった時点でほぼ文字起こしが終わっている状態にするための作り。
// ★文字起こしに使う Gemini は webm を受け付けないため、録音した区間は送信前に
//   splitAudioFile() で 16kHz モノラルの WAV に変換している。
//   1区間が SEGMENT_SECONDS を超えると変換後に2つに割れるので、同じ長さにそろえておく。
const REC_SEGMENT_SECONDS = SEGMENT_SECONDS;

const REC_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];


type Meta = { title: string; date: string; place: string; attendees: string; agenda: string };
type Source = 'record' | 'file' | 'paste';

// 文字起こしの進み具合。利用者から見て「止まっている」と「処理中」を区別するために持つ。
//   decoding  … ブラウザで音声を読み込み、送れる形（WAV）に変換している
//   uploading … その区間をサーバへ送っている（1区間 約2.9MB）
//   analyzing … サーバ側で Gemini が音声を文字にしている
//   spacing   … 無料枠の上限を超えないよう、次を送るまで間隔をあけている（正常）
//   waiting   … 送りすぎで断られたので、少し待ってから同じ区間を送り直す
type Phase = 'idle' | 'decoding' | 'uploading' | 'analyzing' | 'spacing' | 'waiting';

const PHASE_LABEL: Record<Exclude<Phase, 'idle'>, string> = {
  decoding: '音声を読み込んでいます',
  uploading: 'アップロード中',
  analyzing: '解析中（AIが文字に起こしています）',
  spacing: '無料枠の上限に合わせて間隔をあけています',
  waiting: '混み合っているため待っています',
};

// 送信が断られたときに待つ秒数（Gemini が待ち時間を指定してきたらそちらを使う）。
// 無料枠は短い時間に続けて送ると断られるので、あきらめずに待って送り直す。
const RETRY_WAITS = [15, 30, 60, 90];

// 1分あたりの送信上限が分からないときの既定値（gemini-3.6-flash の無料枠と同じ）。
const DEFAULT_RPM = 5;

// 1分あたり rpm 回までに収まる、送信と送信の間隔（ミリ秒）。
// 1秒ぶん余裕を足す（Google 側と時計がずれていても超えないようにするため）。
function gapFromRpm(rpm: number): number {
  const n = rpm > 0 ? rpm : DEFAULT_RPM;
  return Math.ceil(60000 / n) + 1000;
}

// 待てば通る見込みのある失敗か。
function isRetryable(reason: string): boolean {
  return reason === 'rate_limited' || reason === 'upstream_busy' || reason === 'network_error';
}

// これが出たら残りの区間を送っても同じ結果にしかならない（＝すぐ止める）。
function isFatal(reason: string): boolean {
  return (
    reason === 'not_configured'
    || reason === 'unsupported_type'
    || reason === 'invalid_key'
    || reason === 'quota_exceeded'
  );
}

const EMPTY_META: Meta = { title: '', date: '', place: '', attendees: '', agenda: '' };

// 1区間を送った結果。失敗は例外にせず、理由を持ったまま呼び出し側へ返す。
type SegResult =
  | { ok: true; text: string }
  | { ok: false; reason: string; detail?: string; retryAfterSec?: number };

// 何区間が文字にできて、何区間が落ちたか。終わったときの案内はこれだけを見て決める。
type RunTally = {
  total: number; // 区間の総数
  done: number; // 送り終えた区間数（打ち切ったときは総数より少ない）
  ok: number;
  failed: number;
  reason: string;
  detail: string;
};

// 文字起こしが一通り終わったときの案内文。
// 「終わりました」とだけ出して中身が空、という状態を作らないための分岐。
function runSummary(t: RunTally): { note: string; warn: string; err: string } {
  if (t.ok === 0) {
    const why = transcribeError(t.reason || 'failed');
    const tail = t.detail ? `（${t.detail}）` : '';
    // 途中で打ち切ったときは「全部試した」と誤解させない書き方にする。
    const head = t.done < t.total
      ? `文字起こしできませんでした。${t.total}区間のうち${t.done}区間を試した時点で中止しました。`
      : `文字起こしできませんでした（${t.total}区間すべて）。`;
    return { note: '', err: `${head}${why}${tail}`, warn: '' };
  }
  if (t.failed > 0) {
    return {
      note: `文字起こしが終わりました（${t.total}区間中${t.ok}区間）。「議事録を作成」を押してください。`,
      warn: `${t.failed}区間は文字にできませんでした（${transcribeError(t.reason)}）。`
        + 'その部分は議事録に入りません。足りないところは「議事録メモ」に書き足してください。',
      err: '',
    };
  }
  return { note: '文字起こしが終わりました。「議事録を作成」を押してください。', warn: '', err: '' };
}

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const t of REC_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(t)) return t;
    } catch {}
  }
  return '';
}

// 接続テストが返す、APIキー1本ぶんの状態。
type KeyState = { no: number; ok: boolean; reason?: string; detail?: string };

// キー一覧に並べる短いラベル（「キー2：1日の枠を使い切り」の後ろ側）。
function keyStateLabel(k: KeyState): string {
  if (k.ok) return '使えます';
  switch (k.reason) {
    case 'quota_exceeded':
      return '1日の枠を使い切り';
    case 'rate_limited':
      return '一時的に制限中';
    case 'invalid_key':
      return 'キーが無効';
    case 'model_not_found':
      return 'モデル名が違う';
    case 'upstream_busy':
      return 'Gemini側が不調';
    case 'timeout':
      return '応答なし';
    default:
      return '使えません';
  }
}

// 文字起こしAPIが返す失敗理由を、そのまま画面に出せる日本語にする。
// 「何が起きたか」と「次にどうすればよいか」が分かる文にすること
//（原因が分からないまま全区間が失敗すると、画面上は空っぽになるだけで理由が追えない）。
function transcribeError(reason: string): string {
  switch (reason) {
    case 'not_configured':
      return '音声の自動文字起こしが未設定です。管理者に GEMINI_API_KEY の設定を依頼してください。';
    case 'invalid_key':
      return 'APIキーが無効か、権限がありません。管理者に GEMINI_API_KEY の確認を依頼してください。';
    case 'quota_exceeded':
      return '登録されているAPIキーがすべて、Gemini の1日あたりの利用枠を使い切りました。'
        + '日付が変わると戻ります。'
        + '急ぐ場合は、他のアプリで文字起こしして「文字起こしを貼り付け」から入れてください。';
    case 'model_not_found':
      return 'モデル名が違います。管理者に環境変数 GEMINI_MODEL の確認を依頼してください。';
    case 'rate_limited':
      return '短い時間に送りすぎて断られました（無料枠の制限）。時間をおいてお試しください。';
    case 'upstream_busy':
      return 'Gemini 側が混み合っています（使えるモデルを順に試しましたが、どれも空いていませんでした）。'
        + '時間をおいてお試しください。';
    case 'too_large':
      return '音声の区間が大きすぎて送れませんでした。管理者にご連絡ください。';
    case 'unsupported_type':
      return 'この音声形式には対応していません。mp3 / m4a / wav などでお試しください。';
    case 'blocked':
      return '文字起こしが安全フィルタで止められました。該当の区間だけ手で入力してください。';
    case 'timeout':
      return '文字起こしに時間がかかりすぎました。時間をおいてもう一度お試しください。';
    default:
      return '原因を特定できませんでした。時間をおいてもう一度お試しください。';
  }
}

function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function fmtDate(s: string) {
  const m = s.match(/(\d{1,4})[/-](\d{1,2})[/-](\d{1,2})/);
  return m ? `${Number(m[2])}/${Number(m[3])}` : s;
}

// 職員の一覧にある名前（Zoom のホスト担当に選べる人）。
const STAFF_NAMES = new Set(STAFF.flatMap((g) => g.names));

export default function DeptMinutesUI({ name, campus }: { name: string; campus: string }) {
  const [meta, setMeta] = useState<Meta>({ ...EMPTY_META, date: todayLocal() });
  const [source, setSource] = useState<Source>('record');
  const [transcript, setTranscript] = useState('');
  // 会議中に人が取ったメモ（任意）。音声と一緒にAIへ渡す。
  const [memo, setMemo] = useState('');
  const [draft, setDraft] = useState('');
  const [instruction, setInstruction] = useState('');

  const [configured, setConfigured] = useState<boolean | null>(null);
  // キー1本あたり1分間に送ってよい回数（サーバの設定から受け取る）。無料枠は 5。
  const [rpm, setRpm] = useState(DEFAULT_RPM);
  // 設定されているAPIキーの本数。別プロジェクトのキーは上限が別なので、
  // 本数ぶんだけ速く送れる（2本なら1分あたり10回）。
  const [keyCount, setKeyCount] = useState(1);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [queued, setQueued] = useState(0); // 文字起こし待ちの区間数
  const [fileProgress, setFileProgress] = useState({ done: 0, total: 0 });
  // いま何をしているか（無反応に見えないよう画面に出す）。
  const [phase, setPhase] = useState<Phase>('idle');
  const [uploadPct, setUploadPct] = useState(0);
  // 送り直しの待ち時間（残り秒）。止まっているように見えないよう画面に出す。
  const [waitLeft, setWaitLeft] = useState(0);
  // 処理中の取りこぼし件数。1件ごとに赤字を出すと「うまくいっているのに警告が出る」ので、
  // 途中は件数だけ控えめに見せ、終わったときにまとめて1行で伝える。
  const [failedSegs, setFailedSegs] = useState(0);
  // 直前の取り込み結果。手順2の行にも結果を出すために持つ
  //（赤い案内は手順3の下に出るので、長い音声だと気づかないまま終わってしまう）。
  const [lastRun, setLastRun] = useState<RunTally | null>(null);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');
  // 「一部だけ落ちた」ときの注意。失敗（赤）ではないので色を分ける。
  const [warn, setWarn] = useState('');
  const [err, setErr] = useState('');

  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState('');
  const [checkOk, setCheckOk] = useState(false);

  const [decisions, setDecisions] = useState<DecisionRow[]>([]);
  const [meetings, setMeetings] = useState<MinutesRow[]>([]);
  const [panelTab, setPanelTab] = useState<'meetings' | 'decisions'>('meetings');
  const [openMeeting, setOpenMeeting] = useState<MinutesRow | null>(null);
  // 保存済みの議事録を［修正］で開いているときだけ入る。
  // これを付けて保存すると新しい行を作らず、元の議事録を上書きする。
  const [editingId, setEditingId] = useState('');
  const [decFilter, setDecFilter] = useState('');
  const [showTemplate, setShowTemplate] = useState(false);
  // 文字起こしは普段は隠しておく（必要なときだけ開く）。
  const [showTranscript, setShowTranscript] = useState(false);

  // ---- 事前共有（会議の前に手順1の内容を全部門へ出しておく） ----
  // 事前共有した会議の ID。議事録の保存時に添えて、事前共有と議事録を結び付ける。
  const [shareId, setShareId] = useState('');
  // 事前共有したときの手順1の内容。共有後に直したかどうか（更新が要るか）を見分ける。
  const [shareSnap, setShareSnap] = useState('');
  const [sharing, setSharing] = useState(false);
  // 事前共有の結果は手順1の中に出す（ふだんの案内は手順3の下に出るので、押した場所から見えない）。
  const [shareMsg, setShareMsg] = useState('');
  const [shareErr, setShareErr] = useState('');
  const [preshares, setPreshares] = useState<PreshareRow[]>([]);
  // ---- Zoom連携（事前共有を出すときに Zoom ミーティングを作る） ----
  // 使える Zoom アカウント（公式1・公式2）。接続情報が未設定なら空で、Zoom の欄は画面に出ない。
  const [zoomAccounts, setZoomAccounts] = useState<{ id: string; label: string }[]>([]);
  const [zoomDefault, setZoomDefault] = useState('');
  // 自分で選んだときだけ値が入る（null・'' のあいだは、事前共有済みの内容か部門の既定に従う）。
  const [zoomChoice, setZoomChoice] = useState<boolean | null>(null);
  // Zoom のホスト担当（1人）。選ばなければ、事前共有する本人。
  const [zoomHostChoice, setZoomHostChoice] = useState('');
  const [zoomAccountChoice, setZoomAccountChoice] = useState('');
  // 智翔館AI から足された、この部門の「議題の候補」（事前共有がまだ無かったときに足されたもの）
  const [agendaCands, setAgendaCands] = useState<AgendaCandidate[]>([]);
  const [openPreshare, setOpenPreshare] = useState<{ row: PreshareRow; when: string } | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const segTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingRef = useRef(false);
  const queueRef = useRef<Blob[]>([]);
  const workingRef = useRef(false);
  // 録音は区切りごとに何度も pump() を通るので、成否の数はここにためる。
  const tallyRef = useRef<RunTally>({ total: 0, done: 0, ok: 0, failed: 0, reason: '', detail: '' });
  // キーごとに「最後に送り始めた時刻」を持つ。
  // 無料枠の上限は Google のプロジェクト単位なので、別アカウントのキーは別枠。
  // キー1本ずつこの間隔を守れば、全体では本数ぶんだけ速く送れる。
  const lastSendAt = useRef<number[]>([0]);
  const gapRef = useRef(gapFromRpm(DEFAULT_RPM));
  const keyCountRef = useRef(1);
  const mimeRef = useRef('');
  // 下書きを読み終えたか。ref ではなく state にしているのは、
  // 読み込み直後の保存が「まだ反映されていない空の値」を書いてしまうのを防ぐため
  //（ref だと読み込みと同じ描画で保存側が動き、保存済みの下書きを消してしまう）。
  const [hydrated, setHydrated] = useState(false);

  // ---- 下書きの保持（会議の録音は取り直せないので、リロードでも消さない） ----
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const j = JSON.parse(raw);
        if (j?.meta) setMeta({ ...EMPTY_META, ...j.meta });
        if (typeof j?.transcript === 'string') setTranscript(j.transcript);
        if (typeof j?.memo === 'string') setMemo(j.memo);
        if (typeof j?.editingId === 'string') setEditingId(j.editingId);
        if (typeof j?.draft === 'string') setDraft(j.draft);
        if (typeof j?.preshareId === 'string') setShareId(j.preshareId);
        if (typeof j?.preshareSnap === 'string') setShareSnap(j.preshareSnap);
        // ダッシュボードから移ってきたときの案内（一度だけ出す。保存し直すときには書かないので消える）
        if (typeof j?.notice === 'string' && j.notice) setShareMsg(j.notice);
      }
    } catch {}
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify({ meta, transcript, memo, draft, editingId, preshareId: shareId, preshareSnap: shareSnap }),
      );
    } catch {}
  }, [hydrated, meta, transcript, memo, draft, editingId, shareId, shareSnap]);

  // ---- 文字起こしが使える設定か ----
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/dept-minutes/transcribe');
        const j = await res.json().catch(() => ({}));
        if (alive) {
          setConfigured(Boolean(j?.configured));
          if (Number(j?.rpm) > 0) setRpm(Number(j.rpm));
          if (Number(j?.keys) > 0) setKeyCount(Number(j.keys));
        }
      } catch {
        if (alive) setConfigured(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    gapRef.current = gapFromRpm(rpm);
    keyCountRef.current = Math.max(1, keyCount);
    // 本数が変わったら、足りない分の「最後に送った時刻」を用意する。
    const t = lastSendAt.current;
    while (t.length < keyCountRef.current) t.push(0);
  }, [rpm, keyCount]);

  // 音声を送る前に、キーとモデル名が正しいかを確かめる。
  async function checkSetup() {
    if (checking) return;
    setChecking(true);
    setCheckMsg('確認中…');
    setCheckOk(false);
    try {
      const res = await fetch('/api/dept-minutes/transcribe?check=1');
      const j = await res.json().catch(() => ({}));
      setConfigured(Boolean(j?.configured));
      if (j?.ok && !j?.modelOk) {
        const s = Array.isArray(j.suggestions) ? j.suggestions.slice(0, 4).join(' / ') : '';
        setCheckOk(false);
        setCheckMsg(
          `キーは有効ですが、モデル「${j.model}」が使えません。`
          + `環境変数 GEMINI_MODEL を次のいずれかに変えてください：${s || '（候補を取得できませんでした）'}`,
        );
      } else if (j?.ok) {
        // キーは1本とは限らない。何本目がどういう状態かをそのまま並べて出す。
        const rows: KeyState[] = Array.isArray(j.keys) ? j.keys : [];
        const usable = Number(j.usable || 0);
        const detail = rows.map((k) => `キー${k.no}：${keyStateLabel(k)}`).join('／');
        setCheckOk(usable > 0);
        if (usable > 0) {
          setCheckMsg(
            `接続できました。モデル「${j.model}」で文字起こしします。`
            + (rows.length > 1 ? `APIキー${rows.length}本中${usable}本が使えます（${detail}）。` : ''),
          );
        } else {
          // 理由がキーごとに違うときに1本目の理由で代表させると嘘になるので、
          // そろっているときだけ詳しい案内を出す。
          const reasons = Array.from(new Set(rows.map((k) => String(k.reason || 'failed'))));
          setCheckMsg(
            `いま文字起こしは通りません（${detail || '理由を特定できませんでした'}）。`
            + (reasons.length === 1
              ? transcribeError(reasons[0])
              : 'キーごとに状態が違います。使えるキーを足すか、時間をおいてお試しください。'),
          );
        }
      } else if (j?.reason === 'not_configured') {
        setCheckMsg('GEMINI_API_KEY が設定されていません。');
      } else if (j?.reason === 'model_not_found') {
        setCheckMsg('モデル名が違います。環境変数 GEMINI_MODEL をご確認ください。');
      } else if (j?.reason === 'invalid_key') {
        setCheckMsg('APIキーが無効か、権限がありません。Google AI Studio のキーをご確認ください。');
      } else if (j?.reason === 'timeout') {
        setCheckMsg('応答がありませんでした。時間をおいてお試しください。');
      } else {
        setCheckMsg('確認に失敗しました。時間をおいてお試しください。');
      }
    } catch {
      setCheckMsg('確認に失敗しました。通信状況をご確認ください。');
    } finally {
      setChecking(false);
      // 接続テストはキーを1本ずつ全部試すので、どのキーも1回ぶん使っている。
      // 押した直後に音声を送ると上限に当たるので、ここから間隔を数え直す。
      lastSendAt.current = lastSendAt.current.map(() => Date.now());
    }
  }

  // 保存済みの議事録（会議ごと）・決定事項（1件ずつ）・事前共有をまとめて読み込む。
  const loadSaved = useCallback(async () => {
    try {
      const [decRes, minRes, preRes] = await Promise.all([
        fetch('/api/dept-minutes/list'),
        fetch('/api/dept-minutes/list?scope=minutes'),
        fetch('/api/dept-minutes/preshare').catch(() => null),
      ]);
      const jd = await decRes.json().catch(() => ({}));
      if (jd?.ok && Array.isArray(jd.items)) setDecisions(jd.items as DecisionRow[]);
      const jm = await minRes.json().catch(() => ({}));
      if (jm?.ok && Array.isArray(jm.items)) setMeetings(jm.items as MinutesRow[]);
      const jp = preRes ? await preRes.json().catch(() => ({})) : {};
      if (jp?.ok && Array.isArray(jp.items)) setPreshares(jp.items as PreshareRow[]);
      if (jp?.ok && Array.isArray(jp.zoom?.accounts)) {
        setZoomAccounts(jp.zoom.accounts as { id: string; label: string }[]);
        setZoomDefault(String(jp.zoom.defaultAccount ?? ''));
      }
      const ca = await fetch(`/api/dept-minutes/agenda?campus=${encodeURIComponent(campus)}`).then((r) => r.json()).catch(() => null);
      if (ca?.ok && Array.isArray(ca.items)) setAgendaCands(ca.items as AgendaCandidate[]);
    } catch {}
  }, [campus]);

  // 議題の候補を、手順1の議題に入れる（入れた候補には「取り込み済み」の印を付ける）
  async function takeAgendaCands() {
    if (!agendaCands.length) return;
    // 足した日（「2026/11/18 10:00」→「11/18」）
    const stamp = (ts: string) => { const m = ts.match(/\d{4}\D(\d{1,2})\D(\d{1,2})/); return m ? `${Number(m[1])}/${Number(m[2])}` : ''; };
    const lines = agendaCands.map((c) => agendaLine(c.item, c.detail, c.user, stamp(c.ts)));
    setMeta((m) => ({ ...m, agenda: `${m.agenda.replace(/\s+$/, '')}${m.agenda.trim() ? '\n' : ''}${lines.join('\n')}` }));
    const ids = agendaCands.map((c) => c.id);
    setAgendaCands([]);
    await fetch('/api/dept-minutes/agenda', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }).catch(() => null);
  }

  useEffect(() => {
    void loadSaved();
  }, [loadSaved]);

  // ---- 文字起こし（1区間ずつ順番に送る） ----
  // 1区間は約2.9MB あり、回線によっては送信だけで時間がかかる。
  // 「アップロード中」と「解析中」を画面で区別するため、fetch ではなく
  // XMLHttpRequest を使って送信の進み具合（upload.onprogress）を拾う。
  const sendSegment = useCallback((blob: Blob, filename: string, keyNo = 1): Promise<SegResult> => {
    return new Promise<SegResult>((resolve) => {
      const form = new FormData();
      form.append('audio', blob, filename);
      // 何本目のキーで送るかは画面が決める（キーを均等に使うため）。
      form.append('keyNo', String(keyNo));

      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/dept-minutes/transcribe');

      // 進捗イベントが来ない環境でも表示が前の段階のまま固まらないよう、
      // 送信を始める時点で「アップロード中」にしておく。
      setPhase('uploading');
      setUploadPct(0);

      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        setPhase('uploading');
        setUploadPct(Math.min(100, Math.round((e.loaded / e.total) * 100)));
      };
      // 送り終わったらサーバ側（Gemini）の処理待ちに変わる。
      xhr.upload.onload = () => {
        setUploadPct(100);
        setPhase('analyzing');
      };
      xhr.onload = () => {
        let j: { ok?: boolean; text?: unknown; reason?: unknown; detail?: unknown; retryAfterSec?: unknown } = {};
        try {
          j = JSON.parse(xhr.responseText);
        } catch {}
        if (j?.ok) {
          resolve({ ok: true, text: String(j.text ?? '') });
          return;
        }
        // 失敗は例外にせず結果として返す。1区間の失敗で全体を止めないため。
        resolve({
          ok: false,
          reason: String(j?.reason ?? 'failed'),
          detail: typeof j?.detail === 'string' ? j.detail : '',
          retryAfterSec: typeof j?.retryAfterSec === 'number' ? j.retryAfterSec : 0,
        });
      };
      xhr.onerror = () => resolve({ ok: false, reason: 'network_error' });
      xhr.onabort = () => resolve({ ok: false, reason: 'aborted' });
      xhr.send(form);
    });
  }, []);

  // 断られた区間は、少し待ってから同じものを送り直す。
  // 無料枠は短い時間に続けて送ると断られるため、ここで粘らないと
  // 1区間の失敗がそのまま全区間の失敗に広がってしまう。
  // 前回の送信から gapRef.current だけ経つまで待つ。
  // 断られてから待つのではなく、はじめから超えない速さで送るための待ち時間なので、
  // 画面には「混み合っている」ではなく「間隔をあけています」と出す。
  // いちばん早く空くキーを選び、そのキーの間隔が明けるまで待つ。
  // 返り値は使うキーの番号（1始まり）。これをサーバへ渡して、キーを均等に使う。
  const holdForRate = useCallback(async (): Promise<number> => {
    for (;;) {
      const t = lastSendAt.current;
      let best = 0;
      for (let i = 1; i < keyCountRef.current; i++) {
        if ((t[i] ?? 0) < (t[best] ?? 0)) best = i;
      }
      const left = Math.ceil(((t[best] ?? 0) + gapRef.current - Date.now()) / 1000);
      if (left <= 0) {
        t[best] = Date.now();
        return best + 1;
      }
      setPhase('spacing');
      setWaitLeft(left);
      await new Promise((done) => setTimeout(done, 1000));
    }
  }, []);

  const sendWithRetry = useCallback(
    async (blob: Blob, filename: string): Promise<SegResult> => {
      for (let attempt = 0; ; attempt++) {
        const keyNo = await holdForRate();
        setWaitLeft(0);
        const r = await sendSegment(blob, filename, keyNo);
        if (r.ok || !isRetryable(r.reason) || attempt >= RETRY_WAITS.length) return r;
        // Gemini が「この秒数だけ待て」と言ってきたらそれに従う（長すぎる指定は切り詰める）。
        const wait = r.retryAfterSec && r.retryAfterSec > 0 ? Math.min(r.retryAfterSec, 90) : RETRY_WAITS[attempt];
        setPhase('waiting');
        for (let left = wait; left > 0; left--) {
          setWaitLeft(left);
          await new Promise((done) => setTimeout(done, 1000));
        }
        setWaitLeft(0);
      }
    },
    [sendSegment, holdForRate],
  );

  const pump = useCallback(async () => {
    if (workingRef.current) return;
    workingRef.current = true;
    // 録音中はこの関数が何度も呼ばれるので、結果は ref にためて最後にまとめて伝える。
    const tally = tallyRef.current;
    try {
      while (queueRef.current.length > 0) {
        const blob = queueRef.current[0];
        try {
          // 録音そのままの形式（webm 等）は文字起こし側が受け付けないため、WAV に変換して送る。
          setPhase('decoding');
          const { segments } = await splitAudioFile(blob);
          for (let i = 0; i < segments.length; i++) {
            const r = await sendWithRetry(segments[i], `rec${i + 1}.wav`);
            tally.total += 1;
            if (r.ok) {
              tally.ok += 1;
              if (r.text) setTranscript((prev) => (prev ? `${prev}\n${r.text}` : r.text));
            } else {
              tally.failed += 1;
              tally.reason = r.reason;
              tally.detail = r.detail || '';
              setFailedSegs(tally.failed);
            }
          }
        } catch {
          // WAV への変換そのものに失敗した区間（壊れた録音など）。
          tally.total += 1;
          tally.failed += 1;
          tally.reason = tally.reason || 'decode_failed';
          setFailedSegs(tally.failed);
        }
        queueRef.current.shift();
        setQueued(queueRef.current.length);
      }
      // 区切りごとに赤字を出すと会議中ずっと警告が出てしまうので、
      // 待ち行列が空になった時点で一度だけまとめて伝える。
      if (tally.failed > 0) {
        const sum = runSummary({ ...tally, done: tally.total });
        setWarn(sum.warn);
        setErr(sum.err);
      }
      if (tally.total > 0) setLastRun({ ...tally, done: tally.total });
    } finally {
      workingRef.current = false;
      // 待ち行列が空になったら進捗表示を畳む。
      setPhase('idle');
      setUploadPct(0);
      setWaitLeft(0);
    }
  }, [sendWithRetry]);

  const enqueue = useCallback(
    (blob: Blob) => {
      if (blob.size === 0) return;
      queueRef.current.push(blob);
      setQueued(queueRef.current.length);
      void pump();
    },
    [pump],
  );

  // ---- 録音 ----
  const beginSegment = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) return;
    const mime = mimeRef.current;
    const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    rec.onstop = () => {
      enqueue(new Blob(chunks, { type: mime || 'audio/webm' }));
      if (recordingRef.current) {
        // まだ録音中なら次の区間をすぐ始める（会議は途切れない）。
        beginSegment();
      } else {
        // 終了時のマイク解放は最後の区間を受け取ってから。
        // 先にトラックを止めると、最後の数秒が欠けることがある。
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
    recRef.current = rec;
    rec.start();
    segTimer.current = setTimeout(() => {
      try {
        rec.stop();
      } catch {}
    }, REC_SEGMENT_SECONDS * 1000);
  }, [enqueue]);

  const stopRecording = useCallback(() => {
    recordingRef.current = false;
    setRecording(false);
    if (segTimer.current) clearTimeout(segTimer.current);
    if (tickTimer.current) clearInterval(tickTimer.current);
    segTimer.current = null;
    tickTimer.current = null;
    // 録音中なら stop() → onstop で最後の区間を受け取ってからマイクを解放する。
    // 録音していなければここで解放する。
    let stopping = false;
    try {
      if (recRef.current && recRef.current.state !== 'inactive') {
        recRef.current.stop();
        stopping = true;
      }
    } catch {}
    recRef.current = null;
    if (!stopping) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  async function startRecording() {
    setErr('');
    setWarn('');
    setNote('');
    setFailedSegs(0);
    setLastRun(null);
    tallyRef.current = { total: 0, done: 0, ok: 0, failed: 0, reason: '', detail: '' };
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErr('このブラウザは録音に対応していません。録音アプリで録った音声ファイルを添付してください。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = stream;
      mimeRef.current = pickMime();
      recordingRef.current = true;
      setRecording(true);
      setElapsed(0);
      tickTimer.current = setInterval(() => setElapsed((s) => s + 1), 1000);
      beginSegment();
    } catch {
      setErr('マイクを使えませんでした。ブラウザのマイク許可をご確認ください。');
    }
  }

  // 画面を離れるときにマイクを解放する。
  useEffect(() => () => stopRecording(), [stopRecording]);

  // ---- 音声ファイルの添付 ----
  async function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErr('');
    setWarn('');
    setNote('');
    setFailedSegs(0);
    setLastRun(null);
    try {
      // 1時間の音声だと読み込み（WAVへの変換）だけで数十秒かかる。無反応に見えないよう状態を出す。
      setPhase('decoding');
      const { segments, durationSec } = await splitAudioFile(file);
      // 無料枠は1分あたりの回数で止まるので、区間数が多いほど待ち時間で決まる。
      // 「終わらない」と思われないよう、最初に目安を出しておく。
      const perMin = rpm * Math.max(1, keyCount);
      const estMin = Math.max(1, Math.ceil((segments.length * gapRef.current) / (60000 * Math.max(1, keyCount))));
      setNote(
        `${fmtDuration(durationSec)}の音声を${segments.length}区間に分けて文字起こしします。`
        + `無料枠は1分あたり${perMin}回まで`
        + (keyCount > 1 ? `（1分${rpm}回 × APIキー${keyCount}本）` : '')
        + `のため、間隔をあけて送ります（目安 約${estMin}分）。`
        + 'この画面を開いたままお待ちください。',
      );
      setFileProgress({ done: 0, total: segments.length });

      // 1区間ごとに赤字を出すと、ほとんど成功していても警告だらけに見える。
      // 数だけ数えておいて、終わったときに一度だけまとめて伝える。
      const tally: RunTally = { total: segments.length, done: 0, ok: 0, failed: 0, reason: '', detail: '' };
      for (let i = 0; i < segments.length; i++) {
        const r = await sendWithRetry(segments[i], `part${i + 1}.wav`);
        tally.done = i + 1;
        if (r.ok) {
          tally.ok += 1;
          if (r.text) setTranscript((prev) => (prev ? `${prev}\n${r.text}` : r.text));
        } else {
          tally.failed += 1;
          tally.reason = r.reason;
          tally.detail = r.detail || '';
          setFailedSegs(tally.failed);
          // 残りを送っても同じ理由で落ちるだけの失敗は、ここで打ち切る
          //（枠切れのまま40区間送り続けても時間を使うだけなので）。
          if (isFatal(r.reason)) {
            setFileProgress({ done: tally.done, total: segments.length });
            break;
          }
        }
        setFileProgress({ done: i + 1, total: segments.length });
      }

      // 「終わりました」と出すのは、実際に文字が取れたときだけ。
      const sum = runSummary(tally);
      setNote(sum.note);
      setWarn(sum.warn);
      setErr(sum.err);
      setLastRun(tally);
    } catch {
      setErr('この音声ファイルを読み込めませんでした。mp3 / m4a / wav などでお試しください。');
      setNote('');
    } finally {
      setPhase('idle');
      setUploadPct(0);
      setWaitLeft(0);
      setFileProgress({ done: 0, total: 0 });
    }
  }

  // ---- 議事録の生成 ----
  async function generate(mode: 'draft' | 'revise') {
    if (generating) return;
    const text = transcript.trim();
    const memoText = memo.trim();
    if (mode === 'revise') {
      if (!instruction.trim()) return;
      // 保存済みの議事録を［修正］で開いたときは文字起こしが無い。議事録本文が材料になる。
      if (!draft.trim()) {
        setErr('先に議事録を作成してください。');
        return;
      }
    } else if (!text && !memoText) {
      // 録音が無くメモだけの会議もあるので、どちらか一方あれば作れる。
      setErr('先に会議の音声か議事録メモを用意してください。');
      return;
    }
    setErr('');
    setWarn('');
    setNote('');
    setGenerating(true);
    setDraft('');
    try {
      const res = await fetch('/api/dept-minutes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, meta, transcript: text, memo: memoText, draft, instruction }),
      });
      if (!res.ok || !res.body) throw new Error('failed');
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let acc = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        acc += dec.decode(value, { stream: true });
        setDraft(acc);
      }
      if (mode === 'revise') setInstruction('');
    } catch {
      setErr('議事録の作成に失敗しました。もう一度お試しください。');
    } finally {
      setGenerating(false);
    }
  }

  // ---- 事前共有 ----
  // 手順1の内容（会議名・日時・場所・出席者・議題／レジュメ）を、会議の前に全部門へ出す。
  // 2回目からは同じ事前共有を上書きする（同じ会議が何件も並ばないように）。
  async function preshare() {
    if (sharing) return;
    const missing = missingForPreshare(meta);
    if (missing.length > 0) {
      setShareMsg('');
      setShareErr(`${missing.join('・')}を入れてから事前共有してください。`);
      return;
    }
    // Zoom ミーティングを作るには開始日時が要る。読めない書き方のまま送ると、事前共有だけ出て Zoom が作られない。
    if (zoomOn && !parseSchedule(meta.date, localDay())) {
      setShareMsg('');
      setShareErr(zoomErrorText('bad_date'));
      return;
    }
    setSharing(true);
    setShareMsg('');
    setShareErr('');
    try {
      // 事前共有を更新するときは、そのあいだに智翔館AI などから足された議題（・【追加】…）を手元の議題に足してから送る
      //（手元の古い議題で上書きして、足された議題を消さないように）
      let sending = meta;
      if (shareId) {
        const cur = await fetch('/api/dept-minutes/preshare').then((r) => r.json()).catch(() => null);
        const row = Array.isArray(cur?.items) ? (cur.items as PreshareRow[]).find((r) => r.id === shareId) : undefined;
        if (row) {
          const merged = mergeAddedAgenda(meta.agenda, row.agenda);
          if (merged !== meta.agenda) {
            sending = { ...meta, agenda: merged };
            setMeta(sending);
          }
        }
      }
      const res = await fetch('/api/dept-minutes/preshare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: shareId,
          meta: sending,
          ...(zoomOn ? { zoom: { create: true, account: zoomAccount, host: zoomHost } } : {}),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j?.ok) {
        setShareId(String(j.id));
        setShareSnap(metaKey(sending));
        // どこに載ったかはボタンの横の文で伝えているので、ここは結果だけを短く出す。
        const base = j.updated ? '事前共有を更新しました。' : '事前共有しました。';
        const label = zoomAccounts.find((a) => a.id === j.zoom?.account)?.label ?? '';
        const zoomMsg = !j.zoom?.ok
          ? ''
          : j.zoom.action === 'created'
            ? ` Zoom ミーティングを作りました${label ? `（${label}）` : ''}。`
            : ' Zoom ミーティングの会議名・日時もそろえました。';
        setShareMsg(base + zoomMsg);
        // Zoom だけ失敗したとき：事前共有は出ているので、Zoom の理由だけを出す。
        if (j.zoom && !j.zoom.ok) setShareErr(zoomErrorText(j.zoom.reason));
        void loadSaved();
      } else if (j?.reason === 'not_configured') {
        setShareErr('スプレッドシート連携が未設定のため、事前共有できません。管理者にご連絡ください。');
      } else if (j?.reason === 'gas_outdated') {
        setShareErr('Apps Script が古いため事前共有できません。管理者に Apps Script の更新（再デプロイ）を依頼してください。');
      } else {
        setShareErr('事前共有に失敗しました。時間をおいてお試しください。');
      }
    } catch {
      setShareErr('事前共有に失敗しました。通信状況をご確認ください。');
    } finally {
      setSharing(false);
    }
  }

  // 下書き（会議情報・議題）を手順1に読み込み、録音・議事録は空から始める。
  // 事前共有からの読み込みと、議事録からの次回づくりで共通に使う。
  function applyDraft(d: MinutesDraft, msg: string) {
    queueRef.current = [];
    setQueued(0);
    setFailedSegs(0);
    setLastRun(null);
    setMeta({ ...EMPTY_META, ...d.meta });
    setTranscript(d.transcript);
    setMemo(d.memo);
    setDraft(d.draft);
    setEditingId(d.editingId);
    setInstruction('');
    setShareId(d.preshareId ?? '');
    setShareSnap(d.preshareSnap ?? '');
    setZoomChoice(null);
    setZoomAccountChoice('');
    setZoomHostChoice('');
    setOpenPreshare(null);
    setOpenMeeting(null);
    setNote('');
    setWarn('');
    setErr('');
    setShareErr('');
    setShareMsg(msg);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // 録音・文字起こし・作成・保存の途中で読み込むと、取り込み中の文字起こしが別の会議に混ざる。
  function busyForLoad(): boolean {
    if (recording || busyTranscribe || generating || saving) {
      alert('録音・文字起こし・議事録の作成・保存が終わってから読み込んでください。');
      return true;
    }
    return false;
  }

  // 事前共有された会議を、手順1に読み込んで議事録づくりを始める。
  // 事前共有した端末と、会議で録音する端末が違うときに使う（入力し直さずに済み、議事録も結び付く）。
  function loadPreshare(row: PreshareRow) {
    if (busyForLoad()) return;
    if (hasInput && !confirm('入力中の会議情報・文字起こし・議事録を消して、この事前共有の会議を読み込みますか？')) return;
    applyDraft(
      draftFromPreshare(row),
      '事前共有の会議を読み込みました。手順2で音声を取り込んでください。議事録を保存すると、この事前共有に結び付きます。',
    );
  }

  // Zoom の録画から作った文字起こしと議事録の下書きを、手順2・3に読み込む（components/ZoomMinutesBox.tsx）。
  function loadFromRecording(text: string, minutes: string, sourceText: string): boolean {
    if (recording || busyTranscribe || generating || saving) return false;
    if ((transcript.trim() || draft.trim()) && !confirm('いまの文字起こし・議事録を、録画から作った下書きに置き換えますか？')) return false;
    queueRef.current = [];
    setQueued(0);
    setFailedSegs(0);
    setLastRun(null);
    setTranscript(text);
    setDraft(minutes);
    setInstruction('');
    setErr('');
    setWarn('');
    setNote(`Zoom の録画から議事録の下書きを作りました（文字起こし：${sourceText || '録画'}）。内容を確認し、必要なら直してから保存してください。`);
    return true;
  }

  // 部門会議のループ：保存した議事録から次回の会議の下書きを作り、手順1に読み込む。
  // 前回の決定事項・継続審議・ToDo などを議題に引き継ぐので、あとは今回の議題を足して事前共有するだけになる。
  function startNext(prev: PreshareMeta & { minutes: string; id?: string; campus?: string }) {
    if (busyForLoad()) return;
    if (
      hasInput
      && !confirm(
        '次回の会議の下書きを作ります。いま開いている会議の入力（文字起こし・議事録の画面）は閉じます。\n'
        + '保存済みの議事録はそのまま残ります（直しを保存していない場合は、先に保存してください）。',
      )
    ) return;
    applyDraft(
      draftForNext(prev),
      '前回の議事録から、次回の会議情報と議題の下書きを作りました。開催日時と「今回の議題」を書き足して、［事前共有で報告する］を押してください。',
    );
  }

  // ---- 保存 ----
  async function save() {
    if (saving || !draft.trim()) return;
    setErr('');
    setNote('保存中…');
    setSaving(true);
    try {
      const res = await fetch('/api/dept-minutes/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meta, content: draft, id: editingId, preshareId: shareId }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j?.ok) {
        setNote(
          j.updated
            ? `保存しました（${name} が修正／決定事項 ${j.decisions ?? 0} 件を入れ替え）。`
            : `保存しました（決定事項 ${j.decisions ?? 0} 件を全社共有に登録）。`,
        );
        // 続けて直せるよう、保存後も同じ議事録を編集中のままにする。
        if (j.id) setEditingId(String(j.id));
        void loadSaved();
      } else if (j?.reason === 'not_configured') {
        setNote('スプレッドシート連携が未設定のため、この端末にのみ保存しました。');
      } else {
        setErr('保存に失敗しました。時間をおいてお試しください。');
        setNote('');
      }
    } catch {
      setErr('保存に失敗しました。通信状況をご確認ください。');
      setNote('');
    } finally {
      setSaving(false);
    }
  }

  // 保存済みの議事録を［修正］で編集画面へ読み込む。
  // 上書き保存できるよう editingId を持ったままにする。
  function startEdit(row: MinutesRow) {
    if (draft.trim() && !confirm('編集中の議事録を破棄して、保存済みの議事録を読み込みますか？')) return;
    const d = draftFromRow(row);
    setMeta({ ...EMPTY_META, ...d.meta });
    setTranscript(d.transcript);
    setMemo(d.memo);
    setDraft(d.draft);
    setEditingId(d.editingId);
    // 保存済みの議事録を直すときは、事前共有とは切り離す（もう会議は終わっている）。
    setShareId(d.preshareId ?? '');
    setShareSnap(d.preshareSnap ?? '');
    setShareMsg('');
    setShareErr('');
    setOpenMeeting(null);
    setErr('');
    setWarn('');
    setNote(
      d.editingId
        ? '保存済みの議事録を読み込みました。直して「確認しました・保存する」を押すと上書きされます。'
        : '保存済みの議事録を読み込みました。※この議事録には識別子が無いため、保存すると新しい記録として追加されます。',
    );
    // 議事録の欄（手順3）まで送る。
    setTimeout(() => document.querySelector('.dm-draft')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
  }

  function reset() {
    // 何も入っていないときに「すべて消しますか？」と聞くのは分かりにくいので、
    // 残っているものがあるときだけ確認する。
    if (hasInput && !confirm('入力中の会議情報・文字起こし・議事録をすべて消して、新しい会議を始めますか？')) return;
    stopRecording();
    queueRef.current = [];
    setQueued(0);
    setFailedSegs(0);
    setLastRun(null);
    setMeta({ ...EMPTY_META, date: todayLocal() });
    setTranscript('');
    setMemo('');
    setDraft('');
    setEditingId('');
    setInstruction('');
    setShareId('');
    setShareSnap('');
    setZoomChoice(null);
    setZoomAccountChoice('');
    setZoomHostChoice('');
    setShareMsg('');
    setShareErr('');
    setNote('');
    setWarn('');
    setErr('');
  }

  const set = (k: keyof Meta) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setMeta((m) => ({ ...m, [k]: e.target.value }));

  // ---- 開催日時を、日付・開始・終了から選ぶ ----
  // 開催日時は自由に書ける欄のままにしてある（「9/10(木) 18時〜」のような書き方も残せるように）。
  // 下の3つの入力は、その欄を「2026/11/25 13:00〜14:00」の形で書き直すための補助。
  // Zoom ミーティングの開始日時もこの欄から読むので、選んで入れると読み違いが起きない。
  const today = localDay();
  const when = splitSchedule(meta.date, today);
  const setWhen = (part: Partial<typeof when>) => {
    // 日付を消したときは、欄ごと空にする。
    if (part.day === '') {
      setMeta((m) => ({ ...m, date: '' }));
      return;
    }
    const next = { ...when, ...part };
    // 時刻を先に選んだときは、日付を今日にしておく。
    setMeta((m) => ({ ...m, date: formatSchedule(next.day || today, next.start, next.end) }));
  };

  // ---- Zoom連携 ----
  // いま手順1に開いている会議の事前共有（事前共有済みのときだけ）。
  const shareRow = shareId ? preshares.find((r) => r.id === shareId) : undefined;
  const zoomReady = zoomAccounts.length > 0;
  // 既定：新しい会議では作る。事前共有済みの会議では、そのとき作ったかどうかに合わせる。
  const zoomOn = zoomReady && (zoomChoice ?? (shareRow ? Boolean(shareRow.zoomMeetingId) : true));
  const zoomWanted = zoomAccountChoice || shareRow?.zoomAccount || zoomDefault;
  const zoomAccount = zoomAccounts.some((a) => a.id === zoomWanted) ? zoomWanted : zoomDefault;
  // 事前共有は済んでいるが、Zoom ミーティングがまだ無い（または別のアカウントで作り直す）。
  // ホスト担当に選べる人：自分と、出席者のうち職員の一覧にある人（いまの担当が別の人なら、その人も）。
  const zoomHost = zoomHostChoice || shareRow?.zoomHost || name;
  const zoomHostChoices = Array.from(
    new Set([name, ...splitAttendees(meta.attendees).filter((n) => STAFF_NAMES.has(n)), zoomHost]),
  );
  const zoomPending = zoomOn && Boolean(shareRow)
    && (!shareRow?.zoomMeetingId || shareRow.zoomAccount !== zoomAccount || (shareRow.zoomHost ?? shareRow.user) !== zoomHost);

  // 音声の読み込み中は区間数がまだ決まっていないので、phase も見て「処理中」と判断する
  //（ここを落とすと、1時間の音声の読み込み中だけ画面が無反応に見える）。
  const busyTranscribe = phase !== 'idle' || queued > 0 || fileProgress.total > 0;
  // 前の会議の入力が残っているか（開催日は今日が最初から入っているので数えない）。
  const hasInput = Boolean(
    meta.title.trim() || meta.place.trim() || meta.attendees.trim() || meta.agenda.trim()
    || transcript.trim() || memo.trim() || draft.trim(),
  );
  // 録音・メモ・議事録が残っているか（別の会議に混ざると困るもの）。
  // 会議情報だけのとき（事前共有や次回の下書きを読み込んだ直後など）は「入力中の会議」として扱い、警告にはしない。
  const hasWork = Boolean(transcript.trim() || memo.trim() || draft.trim());
  // 事前共有のあとで手順1を直したか（直したら「更新する」を押してもらう）。
  const shareDirty = Boolean(shareId) && metaKey(meta) !== shareSnap;
  // 事前共有は「会議の前」のものなので、議事録の中身がまだ無いときに出す。
  // ★以前は editingId（上書き保存のための議事録ID）で判断していたが、これは議事録を
  //   保存したあとも残り、端末にも保存される。そのため事前共有をしていない会議を一度
  //   保存すると、次に画面を開いたときもボタンが出ないままになっていた。
  //   会議が終わったかどうかは議事録の中身で判断する（事前共有済みなら状態を出したいので常に出す）。
  const showShare = Boolean(shareId) || !draft.trim();
  const upcoming = upcomingPreshares(preshares, localDay());
  const shownDecisions = decisions.filter((d) => (decFilter ? d.campus === decFilter : true));
  const shownMeetings = meetings.filter((m) => (decFilter ? m.campus === decFilter : true));
  // 絞り込みの選択肢は、議事録と決定事項の両方に出てくる部門から作る。
  const campusesInList = Array.from(
    new Set([...meetings.map((m) => m.campus), ...decisions.map((d) => d.campus)].filter(Boolean)),
  );

  return (
    <div className="dm">
      <div className="page-head">
        <h1>部門会議</h1>
        <p>
          {campus}／{name} さん。会議の前に議題を事前共有し、会議を録音して議事録にまとめ、
          その議事録から次回の事前共有をつくります。保存した決定事項は全部門で見られます。
        </p>
        {/* 部門会議のループ。押すとその手順へ移る。 */}
        <ol className="dm-loop" aria-label="部門会議の流れ">
          <li><a href="#dm-step-1">1 事前共有</a></li>
          <li><a href="#dm-step-2">2 録音・取り込み</a></li>
          <li><a href="#dm-step-3">3 議事録の確認・保存</a></li>
          <li><a href="#dm-step-4">4 次回の事前共有へ</a></li>
        </ol>
      </div>

      <div className="dm-body">
        <div className="dm-main">
          {/* 会議ごとに必ずここから始めてもらう。
              右上に置いていたときは気づかれず、前の会議の入力が残ったまま
              次の会議を書き足してしまうことがあったため、手順1のすぐ上に出している。 */}
          <div className={`dm-start ${hasWork ? 'left' : ''}`}>
            <div className="dm-start-text">
              <strong>
                {hasWork
                  ? '前の会議の内容が残っています'
                  : hasInput
                    ? `入力中の会議：${meta.title.trim() || '（会議名未入力）'}`
                    : 'まずはここから'}
              </strong>
              <span>
                {hasWork
                  ? '別の会議を始めるときは、先に「新しい会議を始める」を押してください。'
                    + '会議情報・文字起こし・議事録をすべて消して、まっさらな状態にします。'
                  : hasInput
                    ? 'この会議の続きは、下の手順から進めてください。別の会議を始めるときは「新しい会議を始める」を押してください。'
                    : '新しい会議の状態です。このまま下の「1 会議の情報・事前共有」から入力してください。'}
              </span>
            </div>
            <button className="dm-start-btn" onClick={reset} disabled={generating || saving || recording}>
              新しい会議を始める
            </button>
          </div>

          {/* ---------- 1. 会議情報 ---------- */}
          <section className="dm-step" id="dm-step-1">
            <h2><span className="dm-num">1</span>会議の情報・事前共有</h2>
            <div className="dm-fields">
              <label>
                <span>会議名</span>
                <input value={meta.title} onChange={set('title')} placeholder="例：小中等部 定例会議" />
              </label>
              <label>
                <span>開催日時</span>
                <input value={meta.date} onChange={set('date')} placeholder="例：2026/9/10 18:00〜19:00" />
                {/* 日付・開始・終了から選ぶと、上の欄に「2026/9/10 18:00〜19:00」の形で入る */}
                <div className="dm-when">
                  <input type="date" aria-label="開催日" value={when.day} onChange={(e) => setWhen({ day: e.target.value })} />
                  <input type="time" aria-label="開始時刻" step={300} value={when.start} onChange={(e) => setWhen({ start: e.target.value })} />
                  <input
                    type="time" aria-label="終了時刻" step={300} value={when.end} disabled={!when.start}
                    onChange={(e) => setWhen({ end: e.target.value })}
                  />
                </div>
              </label>
              <label>
                <span>場所</span>
                <input value={meta.place} onChange={set('place')} placeholder="例：本部会議室 / オンライン" />
              </label>
              {/* 出席者は、部門を選んで名前にチェックを入れる（components/AttendeePicker.tsx） */}
              <div className="wide dm-att-field">
                <span>出席者</span>
                <AttendeePicker
                  value={meta.attendees}
                  onChange={(v) => setMeta((m) => ({ ...m, attendees: v }))}
                  campus={campus}
                />
              </div>
              <label className="wide">
                <span>予定していた議題、または会議のレジュメ（任意）</span>
                <textarea
                  className="dm-agenda"
                  value={meta.agenda}
                  onChange={set('agenda')}
                  placeholder={
                    '1行1件の箇条書きでも、レジュメをそのまま貼り付けても構いません。\n\n'
                    + '例1（箇条書き）\n9月の生徒数と対策\n中間テスト対策の役割分担\n\n'
                    + '例2（レジュメを貼り付け）\n1. 9月度 実績報告\n   (1) 生徒数・前年比\n   (2) 体験申込の状況\n2. 中間テスト対策について\n   ・担当の割り振り'
                  }
                />
              </label>
            </div>
            {agendaCands.length > 0 && (
              <div className="dm-agenda-cands">
                <div className="dm-agenda-cands-title">💡 智翔館AI から足された議題の候補（{agendaCands.length}件）</div>
                <ul>
                  {agendaCands.map((c) => (
                    <li key={c.id}>
                      {c.item}
                      {c.detail ? `（${c.detail}）` : ''}
                      <span className="dm-agenda-cands-by">〔{c.user} {c.ts.slice(0, 10)}〕</span>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => void takeAgendaCands()}>議題に入れる</button>
              </div>
            )}
            <p className="dm-hint">
              入れておくと、「予定どおり進んだか」「話し合えなかった議題はどれか」まで議事録に出ます。
              レジュメを貼った場合は、その見出しをそのまま議題名に使います。
              なお、レジュメに書いてあるだけで会議で触れられなかった内容が、
              決まったことのように議事録に載ることはありません。
            </p>

            {/* 会議の前に手順1の内容を全部門へ出しておく。出席者はダッシュボードで
                議題・レジュメを見ながら会議を進められる。 */}
            {/* 出せないときに黙って消すと「ボタンが無くなった」と分からなくなるので、
                理由と次にどうすればよいかを必ず出す。 */}
            {!showShare && (
              <div className="dm-share past">
                <div className="dm-share-row">
                  <button className="dm-share-btn" onClick={reset} disabled={generating || saving || recording}>
                    新しい会議を始める
                  </button>
                  <span className="dm-share-text">
                    いまは保存済みの議事録を開いています。会議はもう終わっているため、事前共有は出していません。
                    次の会議の事前共有をするときは、左のボタンで新しい会議を始めてください。
                  </span>
                </div>
              </div>
            )}

            {showShare && (
              <div className={`dm-share ${shareId && !shareDirty && !zoomPending ? 'done' : ''}`}>
                {/* Zoom 連携が設定されているときだけ出す（Vercel の ZOOM_1_… / ZOOM_2_…） */}
                {zoomReady && (
                  <div className="dm-zoom">
                    <label className="dm-zoom-check">
                      <input type="checkbox" checked={zoomOn} onChange={(e) => setZoomChoice(e.target.checked)} />
                      Zoom ミーティングも作る
                    </label>
                    {zoomOn && zoomAccounts.length > 1 && (
                      <select
                        aria-label="使う Zoom アカウント"
                        value={zoomAccount}
                        onChange={(e) => setZoomAccountChoice(e.target.value)}
                      >
                        {zoomAccounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                      </select>
                    )}
                    {zoomOn && (
                      <label className="dm-zoom-host">
                        ホスト担当
                        <select value={zoomHost} onChange={(e) => setZoomHostChoice(e.target.value)}>
                          {zoomHostChoices.map((n) => <option key={n} value={n}>{n}{n === name ? '（自分）' : ''}</option>)}
                        </select>
                      </label>
                    )}
                    <span className="dm-zoom-text">
                      {zoomOn
                        ? '開催日時の開始時刻で Zoom ミーティングを作り、事前共有のカードに［Zoomに参加］を出します。ホスト担当の方にだけ［ホストとして開始］が出て、開始するとクラウド録画が始まります（ホスト担当は出席者から選べます）。'
                        : '対面だけの会議など、Zoom を使わないときはこのままで構いません。'}
                    </span>
                  </div>
                )}
                <div className="dm-share-row">
                  <button
                    className="dm-share-btn"
                    onClick={() => void preshare()}
                    disabled={sharing || (Boolean(shareId) && !shareDirty && !zoomPending)}
                  >
                    {sharing
                      ? '送信中…'
                      : !shareId
                        ? '事前共有で報告する'
                        : shareDirty
                          ? '事前共有を更新する'
                          : zoomPending
                            ? 'Zoom ミーティングを作る'
                            : '✓ 事前共有済み'}
                  </button>
                  <span className="dm-share-text">
                    {!shareId
                      ? '会議の前に押すと、会議名・日時・場所・出席者・議題（レジュメ）がダッシュボードに載り、全部門が見ながら会議を進められます。'
                      : shareDirty
                        ? '事前共有のあとで会議の情報を直しました。［事前共有を更新する］を押すと、ダッシュボードにも反映されます。'
                        : zoomPending
                          ? '事前共有は済んでいます。左のボタンを押すと、この会議の Zoom ミーティングを作ってカードに載せます。'
                          : 'ダッシュボードの「部門会議の事前共有」に載っています。議事録を保存すると、そこから外れて「直近の議事録」に移ります。'}
                  </span>
                  {/* この会議の Zoom（作ってあるときだけ） */}
                  {shareRow && <ZoomButtons row={shareRow} />}
                </div>
                {shareMsg && <p className="dm-note ok">{shareMsg}</p>}
                {shareErr && <p className="dm-note err">{shareErr}</p>}
              </div>
            )}
          </section>

          {/* ---------- 2. 音声 → 文字起こし ---------- */}
          <section className="dm-step" id="dm-step-2">
            <h2><span className="dm-num">2</span>会議の音声を取り込む</h2>

            {/* Zoom ミーティングで開いた会議は、録画からそのまま議事録の下書きを作れる */}
            {shareRow?.zoomMeetingId && shareRow.canRecord && !editingId && (
              <ZoomMinutesBox
                row={shareRow}
                disabled={recording || busyTranscribe || generating || saving}
                onLoad={loadFromRecording}
              />
            )}

            {configured === false && (
              <p className="dm-warn">
                音声の自動文字起こしが未設定です。管理者に環境変数 <code>GEMINI_API_KEY</code>（Google AI Studio のAPIキー）
                の設定を依頼してください。設定までは「文字起こしを貼り付け」をご利用いただけます。
              </p>
            )}

            <div className="dm-check">
              <button onClick={() => void checkSetup()} disabled={checking || recording}>
                文字起こしの接続テスト
              </button>
              {checkMsg && <span className={`dm-check-msg ${checkOk ? 'ok' : ''}`}>{checkMsg}</span>}
            </div>

            <div className="dm-tabs">
              <button
                className={`dm-tab ${source === 'record' ? 'active' : ''}`}
                onClick={() => setSource('record')}
                disabled={recording}
              >
                その場で録音
              </button>
              <button
                className={`dm-tab ${source === 'file' ? 'active' : ''}`}
                onClick={() => setSource('file')}
                disabled={recording}
              >
                録音ファイルを添付
              </button>
              <button
                className={`dm-tab ${source === 'paste' ? 'active' : ''}`}
                onClick={() => setSource('paste')}
                disabled={recording}
              >
                文字起こしを貼り付け
              </button>
            </div>

            {source === 'record' && (
              <div className="dm-source">
                <div className="dm-rec">
                  {!recording ? (
                    <button className="dm-rec-btn" onClick={startRecording} disabled={configured === false}>
                      ● 録音を開始
                    </button>
                  ) : (
                    <button className="dm-rec-btn stop" onClick={stopRecording}>
                      ■ 録音を終了
                    </button>
                  )}
                  {recording && <span className="dm-rec-time">録音中 {fmtDuration(elapsed)}</span>}
                </div>
                <p className="dm-hint">
                  録音は{REC_SEGMENT_SECONDS / 60}分ごとに区切って、会議中から順に文字にしていきます。
                  会議が終わるころには文字起こしもほぼ終わっています。画面を閉じると録音は止まります。
                </p>
              </div>
            )}

            {source === 'file' && (
              <div className="dm-source">
                <input
                  type="file"
                  accept="audio/*,video/*"
                  onChange={onPickFile}
                  disabled={configured === false || phase !== 'idle'}
                />
                <p className="dm-hint">
                  スマートフォンの録音アプリ等で録った音声（mp3 / m4a / wav など）を選んでください。
                  長い会議は自動で{SEGMENT_SECONDS}秒ずつに分けて処理します。
                </p>
              </div>
            )}

            {source === 'paste' && (
              <div className="dm-source">
                <p className="dm-hint">
                  他のアプリで文字起こし済みのテキストがあれば、下の欄に直接貼り付けてください。
                </p>
              </div>
            )}

            {/* 文字起こしは画面に出さず内部で保持する。
                40〜60分の会議では数万字になり、直すのは議事録の方なので普段は見せない。
                ただし「貼り付け」は入力欄そのものなので、そのときだけ常に表示する。 */}
            {source === 'paste' ? (
              <label className="dm-transcript">
                <span>文字起こしを貼り付け（{transcript.length.toLocaleString()}字）</span>
                <textarea
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder="他のアプリで文字起こししたテキストをここに貼り付けてください。"
                />
              </label>
            ) : (
              <>
                {busyTranscribe ? (
                  /* いま何をしているか（読み込み／アップロード／解析）と、どこまで進んだかを出す */
                  <div className="dm-work">
                    <div className="dm-work-head">
                      <span className="dm-spinner" aria-hidden="true" />
                      <span className="dm-work-phase">
                        {phase === 'idle' ? '処理中' : PHASE_LABEL[phase]}
                        {phase === 'uploading' && ` ${uploadPct}%`}
                        {phase === 'spacing' && waitLeft > 0 && `（あと${waitLeft}秒）`}
                        {phase === 'waiting' && waitLeft > 0 && `（あと${waitLeft}秒で送り直します）`}
                      </span>
                      {/* 読み込みが終わるまで区間数は決まらないので、決まってから出す */}
                      {fileProgress.total > 0 ? (
                        <span className="dm-work-count">
                          {fileProgress.done} / {fileProgress.total} 区間
                        </span>
                      ) : queued > 0 ? (
                        <span className="dm-work-count">残り {queued} 区間</span>
                      ) : null}
                    </div>
                    <div className="dm-bar">
                      <div
                        className={`dm-bar-fill ${fileProgress.total > 0 ? '' : 'indet'}`}
                        style={
                          fileProgress.total > 0
                            ? { width: `${Math.round((fileProgress.done / fileProgress.total) * 100)}%` }
                            : undefined
                        }
                      />
                    </div>
                    <p className="dm-work-note">
                      {transcript.trim()
                        ? `ここまでに ${transcript.length.toLocaleString()} 字を文字にしました。`
                        : '最初の区間の結果が出るまで少しお待ちください。'}
                      {phase === 'analyzing' && ' 画面を閉じずにお待ちください。'}
                      {phase === 'spacing'
                        && ` 無料枠は1分あたり${rpm * Math.max(1, keyCount)}回まで`
                        + (keyCount > 1 ? `（1分${rpm}回 × APIキー${keyCount}本）` : '')
                        + 'のため、間隔をあけて送っています（異常ではありません）。'}
                      {/* 途中の取りこぼしは件数だけ控えめに出す。詳しい案内は終わってから1行で出す */}
                      {failedSegs > 0 && ` 取りこぼし ${failedSegs} 区間（このまま続けます）。`}
                    </p>
                  </div>
                ) : (
                  <div className={`dm-tstatus ${lastRun && lastRun.ok === 0 ? 'bad' : ''}`}>
                    <span>
                      {transcript.trim()
                        ? `文字起こし完了（${transcript.length.toLocaleString()}字）`
                          + (lastRun && lastRun.failed > 0 ? `／${lastRun.failed}区間は取りこぼし` : '')
                        : lastRun && lastRun.ok === 0
                          ? '文字起こしできませんでした（下の赤い案内をご確認ください）'
                          : '音声を取り込むと、ここで文字起こしが進みます'}
                    </span>
                    {transcript.trim() && (
                      <button className="dm-tlink" onClick={() => setShowTranscript((v) => !v)}>
                        {showTranscript ? '閉じる' : '文字起こしを確認'}
                      </button>
                    )}
                  </div>
                )}
                {showTranscript && (
                  <label className="dm-transcript">
                    <span>文字起こし（通常は直す必要はありません。議事録は次の欄で直せます）</span>
                    <textarea
                      value={transcript}
                      onChange={(e) => setTranscript(e.target.value)}
                    />
                  </label>
                )}
              </>
            )}

            {/* 会議中に手で取ったメモ。録音と一緒に渡すと、聞き取れなかった数字や
                固有名詞をメモ側から補える。録音が無い会議はメモだけでも作れる。 */}
            <label className="dm-memo">
              <span>
                議事録メモ（任意）
                {memo.trim() && <em>　{memo.length.toLocaleString()}字</em>}
              </span>
              <textarea
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder={'会議中に取ったメモがあれば貼り付けてください。箇条書き・断片のままで構いません。\n例：\n・サイトク 9/12開始で決定（池田）\n・バス18:50発に変更 → 総務へ依頼\n・冬期料金は次回持ち越し'}
              />
              <small>
                メモは文字起こしより正確なものとして扱います。数字・固有名詞・担当者名が
                録音と食い違うときはメモのほうを採用します。
              </small>
            </label>

            <div className="dm-actions">
              <button
                className="dm-primary"
                onClick={() => void generate('draft')}
                disabled={generating || (!transcript.trim() && !memo.trim()) || recording}
              >
                {generating ? '作成中…' : '議事録を作成'}
              </button>
              {recording && <span className="dm-note">録音を終了してから作成してください。</span>}
            </div>
          </section>

          {/* ---------- 3. 確認・保存 ---------- */}
          <section className="dm-step" id="dm-step-3">
            <h2><span className="dm-num">3</span>内容を確認して保存</h2>
            {!draft && !generating ? (
              <p className="dm-hint">議事録を作成すると、ここに表示されます。そのまま手で直せます。</p>
            ) : (
              <>
                {generating && (
                  <div className="dm-work-line">
                    <span className="dm-spinner" aria-hidden="true" />
                    <span>
                      {draft ? '議事録を作成中…（下に書き出しています）' : 'AIが議事録を作成しています…'}
                    </span>
                  </div>
                )}
                <textarea
                  className="dm-draft"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="議事録を作成しています…"
                />
                <div className="dm-revise">
                  <input
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    placeholder="AIに直してほしいこと（例：決定事項3の担当を池田に）"
                    onKeyDown={(e) => {
                      // 日本語入力の変換確定でも Enter が来るため、単独の Enter では送らない。
                      // 他の画面と同じく ⌘/Ctrl + Enter で送信する。
                      // isComposing は変換中かどうか（変換中の確定キーを弾く）。
                      if (
                        e.key === 'Enter'
                        && (e.metaKey || e.ctrlKey)
                        && !e.nativeEvent.isComposing
                        && instruction.trim()
                      ) {
                        e.preventDefault();
                        void generate('revise');
                      }
                    }}
                  />
                  <button
                    onClick={() => void generate('revise')}
                    disabled={generating || !instruction.trim()}
                    title="⌘・Ctrl + Enter でも送信できます"
                  >
                    修正を依頼
                  </button>
                </div>
                <div className="dm-actions">
                  <button className="dm-save" onClick={save} disabled={saving || generating || !draft.trim()}>
                    {saving ? '保存中…' : '確認しました・保存する'}
                  </button>
                  <button
                    className="dm-copy"
                    onClick={() => navigator.clipboard?.writeText(draft)}
                    disabled={!draft.trim()}
                  >
                    コピー
                  </button>
                </div>
                <p className="dm-hint">
                  保存すると「■ 決定事項」が1件ずつ切り出され、全部門の決定事項一覧に載ります。
                  決まっていないことが決定事項に混ざっていないか、保存前にご確認ください。
                </p>
              </>
            )}
            {note && <p className="dm-note ok">{note}</p>}
            {warn && <p className="dm-note warn">{warn}</p>}
            {err && <p className="dm-note err">{err}</p>}
          </section>

          {/* ---------- 4. 次回の会議へ（部門会議のループ） ---------- */}
          <section className="dm-step" id="dm-step-4">
            <h2><span className="dm-num">4</span>次回の事前共有へ</h2>
            {editingId && draft.trim() ? (
              <>
                <p className="dm-hint">
                  この議事録から、次回の会議の下書きを作ります。会議名・場所・出席者はそのまま、
                  開催日時は「■ 次回会議」に日付があれば入ります。議題には、前回話し合えなかった議題・
                  決定事項の進捗確認・継続審議・ToDo・持ち越しを引き継ぎます。
                </p>
                <div className="dm-actions">
                  <button
                    className="dm-primary"
                    onClick={() => startNext({ ...meta, minutes: extractMinutes(draft), id: editingId, campus })}
                    disabled={generating || saving || recording}
                  >
                    次回の事前共有をつくる
                  </button>
                </div>
              </>
            ) : (
              <p className="dm-hint">
                議事録を保存すると、その内容から次回の会議の下書き（前回の決定事項・継続審議・ToDo などを
                引き継いだ議題）を作れます。前に保存した議事録からは、右の「保存済みの議事録」の［詳細］→
                ［次回の事前共有をつくる］で作れます。
              </p>
            )}
          </section>
        </div>

        {/* ---------- 右：保存済みの議事録・決定事項 ---------- */}
        <aside className="dm-side">
          {/* 事前共有された会議（全部門）。別の端末で事前共有した会議も、ここから読み込んで議事録を作れる。 */}
          <div className="dm-panel">
            <div className="dm-panel-head">
              <h2>これからの部門会議{upcoming.length > 0 && `（${upcoming.length}）`}</h2>
            </div>
            {upcoming.length === 0 ? (
              <p className="dm-empty">
                事前共有された会議はありません。手順1を入力して［事前共有で報告する］を押すと、こことダッシュボードに載ります。
              </p>
            ) : (
              <PreshareList
                views={upcoming}
                agendaLines={2}
                onOpen={(row, when) => setOpenPreshare({ row, when })}
              />
            )}
          </div>

          <div className="dm-panel">
            <div className="dm-panel-head">
              <h2>保存済みの議事録</h2>
              <button className="dm-reload" onClick={() => void loadSaved()}>更新</button>
            </div>

            <div className="dm-panel-tabs">
              <button
                className={panelTab === 'meetings' ? 'active' : ''}
                onClick={() => setPanelTab('meetings')}
              >
                会議ごと{meetings.length > 0 && `（${meetings.length}）`}
              </button>
              <button
                className={panelTab === 'decisions' ? 'active' : ''}
                onClick={() => setPanelTab('decisions')}
              >
                決定事項{decisions.length > 0 && `（${decisions.length}）`}
              </button>
            </div>

            {campusesInList.length > 0 && (
              <select className="dm-filter" value={decFilter} onChange={(e) => setDecFilter(e.target.value)}>
                <option value="">すべての部門</option>
                {campusesInList.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            )}

            {/* 会議ごと：日付・会議名・議題が見え、［詳細］で議事録全体を開く */}
            {panelTab === 'meetings' && (
              shownMeetings.length === 0 ? (
                <p className="dm-empty">
                  まだ保存された議事録はありません。議事録を保存すると、ここに全部門分が会議ごとに並びます。
                </p>
              ) : (
                <ul className="dm-meet-list">
                  {shownMeetings.slice(0, 40).map((m, i) => {
                    const agenda = summarizeSection(extractSection(m.minutes, '議題') || m.agenda, 3);
                    const decCount = extractDecisions(m.minutes).length;
                    return (
                      <li key={`${m.ts}-${i}`}>
                        <div className="dm-meet-head">
                          <span className="dm-meet-date">{fmtDate(m.date || m.ts)}</span>
                          <span className="dm-dec-campus">{m.campus}</span>
                        </div>
                        <div className="dm-meet-title">{m.title || '（会議名なし）'}</div>
                        {agenda.length > 0 && (
                          <ul className="dm-meet-agenda">
                            {agenda.map((a, k) => <li key={k}>{a}</li>)}
                          </ul>
                        )}
                        <div className="dm-meet-foot">
                          <span className="dm-meet-count">
                            決定 {decCount} 件{m.user && ` ／ ${m.user}`}
                          </span>
                          <button className="dm-detail" onClick={() => setOpenMeeting(m)}>詳細</button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )
            )}

            {/* 決定事項：部門をまたいだ決め事を1件ずつ並べる */}
            {panelTab === 'decisions' && (
              shownDecisions.length === 0 ? (
                <p className="dm-empty">
                  まだ登録された決定事項はありません。議事録を保存すると、ここに全部門分が並びます。
                </p>
              ) : (
                <ul className="dm-dec-list">
                  {shownDecisions.slice(0, 40).map((d, i) => (
                    <li key={`${d.ts}-${i}`}>
                      <div className="dm-dec-head">
                        <span className="dm-dec-campus">{d.campus}</span>
                        <span className="dm-dec-date">{fmtDate(d.date || d.ts)}</span>
                      </div>
                      <div className="dm-dec-title">{d.title || d.detail}</div>
                      {d.detail && d.title && <p className="dm-dec-detail">{d.detail}</p>}
                      <div className="dm-dec-meta">
                        {d.owner && <span>担当：{d.owner}</span>}
                        {d.due && <span>期限：{d.due}</span>}
                        {d.related && <span>関係：{d.related}</span>}
                      </div>
                      {d.meeting && <div className="dm-dec-from">{d.meeting}</div>}
                    </li>
                  ))}
                </ul>
              )
            )}
          </div>

          <div className="dm-panel">
            <div className="dm-panel-head">
              <h2>議事録テンプレート</h2>
              <button className="dm-reload" onClick={() => setShowTemplate((v) => !v)}>
                {showTemplate ? '閉じる' : '見る'}
              </button>
            </div>
            {showTemplate ? (
              <ol className="dm-tpl">
                {templateOutline().map((t) => (
                  <li key={t.heading}>
                    <b>{t.heading}</b>
                    <span>{t.guide}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="dm-empty">
                AIはこのテンプレートに沿って議事録を作り、沿わなかった点を「会議の質チェック」として指摘します。
              </p>
            )}
          </div>
        </aside>
      </div>

      {/* 議事録の詳細（ポップアップ）。ダッシュボードと同じ部品を使う。 */}
      {openMeeting && (
        <MinutesDetail
          row={openMeeting}
          onClose={() => setOpenMeeting(null)}
          onEdit={() => startEdit(openMeeting)}
          onNext={() => startNext(openMeeting)}
        />
      )}
      {/* 事前共有の詳細。いま入力中の会議なら、読み込み直す必要が無いので［この会議の議事録をつくる］を出さない。 */}
      {openPreshare && (
        <PreshareDetail
          row={openPreshare.row}
          when={openPreshare.when}
          me={name}
          viewerCampus={campus}
          onClose={() => setOpenPreshare(null)}
          onStart={openPreshare.row.id === shareId ? undefined : () => loadPreshare(openPreshare.row)}
          onConfirmed={(next) => {
            setPreshares((rows) => rows.map((r) => (r.id === next.id ? next : r)));
            setOpenPreshare((o) => (o ? { ...o, row: next } : o));
          }}
          onSaved={(next) => {
            setPreshares((rows) => rows.map((r) => (r.id === next.id ? next : r)));
            setOpenPreshare((o) => (o ? { ...o, row: next } : o));
            // いま手順1に読み込んでいる会議を直したときは、画面の議題も合わせる。
            if (next.id === shareId) {
              setMeta((m) => ({ ...m, agenda: next.agenda }));
              setShareSnap(metaKey({ ...meta, agenda: next.agenda }));
            }
          }}
          onDeleted={(id) => {
            setPreshares((rows) => rows.filter((r) => r.id !== id));
            setOpenPreshare(null);
            // いま手順1に読み込んでいる会議を消したときは、「事前共有済み」を外す（入力した内容は残す）。
            if (id === shareId) {
              setShareId('');
              setShareSnap('');
              setZoomChoice(null);
              setZoomAccountChoice('');
              setZoomHostChoice('');
              setShareErr('');
              setShareMsg('事前共有を削除しました。もう一度出すときは［事前共有で報告する］を押してください。');
            }
          }}
        />
      )}
    </div>
  );
}
