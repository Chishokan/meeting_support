// 部門会議の「事前共有」（会議の前に、手順1の会議情報と議題・レジュメを全部門へ出しておく）。
// 「部門会議議事録」画面の［事前共有で報告する］で保存し、ダッシュボードの
// 「部門会議の事前共有」に並べる。出席者が議題・レジュメを見ながら会議を進められるようにするため。
//
// ★画面・API・テストのどこからでも読めるよう、ここには import を置かない（型と計算だけ）。
//   保存先は「部門会議事前共有」シート（apps_script/Code.gs の saveDeptPreshare_ / listDeptPreshare_）。

export type PreshareMeta = {
  title: string;
  date: string; // 開催日時（自由入力。例「2026/9/10 18:00〜19:00」）
  place: string;
  attendees: string;
  agenda: string; // 予定していた議題、または会議のレジュメ
};

export type PreshareRow = PreshareMeta & {
  id: string; // 事前共有ID。これを添えて送り直すと元の行を上書きする
  ts: string; // 最初に事前共有した日時
  campus: string;
  user: string; // 事前共有した人
  editedAt: string; // 更新したときだけ入る
  editedBy: string;
  minutesId: string; // この会議の議事録を保存すると入る（入ったらダッシュボードから外す）
  // ---- Zoom連携（事前共有を出したときにアプリが Zoom ミーティングを作った会議だけ入る） ----
  zoomAccount?: string; // '1'（公式1）| '2'（公式2）
  zoomMeetingId?: string;
  zoomJoinUrl?: string; // ［Zoomに参加］で開くURL
  zoomPasscode?: string;
  // いま見ている人が［ホストとして開始］できるか（サーバが決めて返す。lib/zoom/access.ts）。
  canHost?: boolean;
  // いま見ている人がこの事前共有を削除できるか（サーバが決めて返す。下の canDeletePreshare）。
  canDelete?: boolean;
  // いま見ている人が、この会議の Zoom 録画から議事録の下書きを作れるか（lib/zoom/access.ts の canUseRecording）。
  canRecord?: boolean;
  // この会議の Zoom のホスト担当（決めていなければ、事前共有した本人）。ホストとして開始できるのはこの人だけ。
  zoomHost?: string;
  // いま見ている人がホスト担当を替えられるか（その部門の人・事前共有した本人・管理部門）。
  canSetHost?: boolean;
  // いま見ている人はホスト担当だが、共通ログインで入っていないので開始できない。
  hostLoginNeeded?: boolean;
  // 事前共有を見て「確認しました」を付けた人の名前（確認した順）。
  confirmed?: string[];
  // いま見ている人が「確認しました」を付けられるか（出席者に入っているか。lib/attendees.ts の isAttendee）。
  canConfirm?: boolean;
  // 録画から作った下書きの状態（running 作成中 / transcribed 文字起こしまで / done 完成 / error 失敗）。無ければ未作成。
  minutesJob?: 'running' | 'transcribed' | 'done' | 'error';
};

/**
 * 事前共有を削除できる人。
 *   ・その会議の部門の人（事前共有はもともと部門の誰でも直せる）
 *   ・事前共有した本人（別の部門に切り替えて見ているときも消せるように）
 *   ・管理部門（全部門の会議）
 * 議事録を保存済みの事前共有は、議事録との結び付きが切れるので誰も消せない。
 */
export function canDeletePreshare(
  who: { name: string; campus: string } | null | undefined,
  row: { campus: string; user: string; minutesId: string },
  adminCampus: string,
): boolean {
  if (!who || row.minutesId) return false;
  if (who.campus === adminCampus) return true;
  if (row.campus && who.campus === row.campus) return true;
  return Boolean(row.user) && who.name === row.user;
}

// 開催日を過ぎても、議事録が保存されるまでは何日ぶん出しておくか。
// 会議の翌日以降に議事録を作ることもあるので、当日で消さずに少し残す。
export const PRESHARE_KEEP_DAYS = 3;

// 事前共有に必要な欄。議題・レジュメが無いと「見ながら会議を進める」役に立たないので必須にする。
const REQUIRED: { key: keyof PreshareMeta; label: string }[] = [
  { key: 'title', label: '会議名' },
  { key: 'date', label: '開催日時' },
  { key: 'agenda', label: '予定していた議題・レジュメ' },
];

/** 事前共有の前に埋まっていない欄の名前（全部そろっていれば空配列）。 */
export function missingForPreshare(meta: PreshareMeta): string[] {
  return REQUIRED.filter((f) => !String(meta[f.key] ?? '').trim()).map((f) => f.label);
}

/** 会議情報の比較用の値。事前共有したあとに手順1を直したかどうかを見分けるのに使う。 */
export function metaKey(meta: PreshareMeta): string {
  return JSON.stringify([meta.title, meta.date, meta.place, meta.attendees, meta.agenda].map((v) => String(v ?? '').trim()));
}

const pad = (n: number) => String(n).padStart(2, '0');

function ymd(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
}

function validDay(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// 「2026/9/10」「2026-09-10」「2026年9月10日」から年月日を取り出す。
function fullDay(s: string): string {
  const m = s.match(/(\d{4})\s*[/\-.年]\s*(\d{1,2})\s*[/\-.月]\s*(\d{1,2})/);
  if (!m) return '';
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return validDay(y, mo, d) ? ymd(y, mo, d) : '';
}

/** 'YYYY-MM-DD' 同士の日数の差（b − a）。 */
export function dayDiff(a: string, b: string): number {
  const toUtc = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(b) - toUtc(a)) / 86400000);
}

/**
 * 開催日時の欄から開催日（'YYYY-MM-DD'）を読む。読めなければ空文字。
 * 年を省いた「10/14 18:00」は、事前共有した日（ts）の年とみなす。
 * ただし年末に翌年1月の会議を共有したときのように、半年以上前の日付になるなら翌年とする。
 */
export function meetingDay(date: string, ts: string): string {
  const full = fullDay(date);
  if (full) return full;
  const base = fullDay(ts);
  const m = date.match(/(\d{1,2})\s*[/月]\s*(\d{1,2})/);
  if (!m || !base) return '';
  const [mo, d] = [Number(m[1]), Number(m[2])];
  let y = Number(base.slice(0, 4));
  if (!validDay(y, mo, d)) return '';
  if (dayDiff(ymd(y, mo, d), base) > 180) y += 1;
  return validDay(y, mo, d) ? ymd(y, mo, d) : '';
}

/** 端末の今日（'YYYY-MM-DD'）。社員は日本にいる前提で、端末の時計の日付をそのまま使う。 */
export function localDay(now = new Date()): string {
  return ymd(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

// 同じ日の会議を開始時刻の順に並べるための値（「18:00〜」の 18:00）。無ければ最後に回す。
function startTime(date: string): string {
  const m = date.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
  return m ? `${pad(Number(m[1]))}:${m[2]}` : '99:99';
}

export type PreshareView = {
  row: PreshareRow;
  day: string; // 開催日（読めなかったときは事前共有した日）
  offset: number; // 今日から何日後か（0＝今日、1＝明日、-1＝昨日）
  dated: boolean; // 開催日を開催日時の欄から読めたか（読めないときは「今日」などの印を付けない）
};

/**
 * ダッシュボード・議事録画面に出す事前共有を選んで並べる。
 *  ・議事録を保存した会議は外す（「直近の議事録」に移るため）
 *  ・開催日から PRESHARE_KEEP_DAYS 日を過ぎたものは外す（取りやめた会議が残り続けないように）
 *  ・今日 → 明日以降（近い順）→ 過ぎたもの（新しい順）。同じ日は開始時刻の順
 */
export function upcomingPreshares(
  rows: PreshareRow[],
  today: string,
  keepDays = PRESHARE_KEEP_DAYS,
): PreshareView[] {
  const views: PreshareView[] = [];
  for (const row of rows) {
    if (row.minutesId) continue;
    const fromDate = meetingDay(row.date, row.ts);
    const day = fromDate || fullDay(row.ts);
    if (!day) continue;
    const offset = dayDiff(today, day);
    if (offset < -keepDays) continue;
    views.push({ row, day, offset, dated: Boolean(fromDate) });
  }
  return views.sort((a, b) => {
    const pa = a.offset >= 0;
    const pb = b.offset >= 0;
    if (pa !== pb) return pa ? -1 : 1;
    if (a.day !== b.day) return pa ? a.day.localeCompare(b.day) : b.day.localeCompare(a.day);
    return startTime(a.row.date).localeCompare(startTime(b.row.date));
  });
}

/** カードに付ける「今日」「明日」「3日後」「昨日」などの印。開催日を読めなかったときは空。 */
export function whenLabel(v: Pick<PreshareView, 'offset' | 'dated'>): string {
  if (!v.dated) return '';
  if (v.offset === 0) return '今日';
  if (v.offset === 1) return '明日';
  if (v.offset === -1) return '昨日';
  return v.offset > 0 ? `${v.offset}日後` : `${-v.offset}日前`;
}

/** 開催日時をカード向けに短くする（先頭の年を落とす）。「2026/9/10 18:00〜」→「9/10 18:00〜」 */
export function shortDate(date: string): string {
  return date.trim().replace(/^\d{4}\s*[/\-.年]\s*/, '');
}

// ---- 議事録 → 次回の事前共有（部門会議のループ） ----
// 保存した議事録から、次回の会議情報と議題の下書きを作る。
// 引き継ぐのは「話し合えなかった議題」「決定事項（進捗確認）」「継続審議・保留」「ToDo」
// 「次回会議の持ち越し・準備事項」。会議名・場所・出席者は前回と同じものを入れておく。
// ★議事録の見出しは lib/deptMinutesTemplate.ts の MINUTES_SECTIONS と対になっている。
//   見出しの切り出しは lib/deptMinutesDraft.ts の draftForNext() で行い、ここには文字列だけを渡す。

export type CarryDecision = { title: string; owner: string; due: string; detail?: string; reason?: string };

// 前回の議題（事前共有の「今回の議題」）を、次回の「今回の議題」にそのまま写す部門。
// 週礼のように毎回同じ流れ（①生徒数 ②KKTS …）で進める会議は、前回の議題を直すほうが早い。
// 固定のひな形を持たないのは、議題の流れが変わったときにアプリを直さずに済むようにするため。
// ★部門を増やすときはここに足す。
export const REPEAT_AGENDA_DEPTS = ['RED個別'];

/** 前回の議題をそのまま次回に写す部門か。 */
export function repeatsAgenda(campus: string): boolean {
  return REPEAT_AGENDA_DEPTS.includes(campus.trim());
}

/** 議事録の詳細を開くURL（ダッシュボードが ?minutes=ID で開く）。 */
export function minutesHref(id: string): string {
  return `/dashboard?minutes=${encodeURIComponent(id)}`;
}

// 次回の議題の下書きの見出し。カードの要約（agendaPreview）もこれを目印にする。
const CARRY_HEAD = 'からの引き継ぎ】';
const CURRENT_HEAD = '【今回の議題】';

export type NextAgendaInput = {
  title: string; // 前回の会議名
  date: string; // 前回の開催日時
  agenda: string; // ■ 議題
  decisions: CarryDecision[]; // ■ 決定事項
  pending: string; // ■ 継続審議・保留
  todos: string; // ■ ToDo（アクション項目）
  next: string; // ■ 次回会議
  minutesId?: string; // 前回の議事録のID。あれば議事録を開くリンクを添える
  repeatAgenda?: string; // 前回の事前共有の議題。渡すと、その「今回の議題」を次回の「今回の議題」に写す
};

// 中身の無い行（テンプレートのままの「（〜）」・該当なし・【要確認】だけ）か。
function emptyValue(v: string): boolean {
  const t = v.trim();
  return !t || /^[（(].*[）)]$/.test(t) || /^(該当なし|特になし|なし|未定|空欄|【要確認】)$/.test(t);
}

// 「担当：池田 ／ 期限：」のように「／」で並んだ項目から、空の項目を落とす。
// 区切りは全角の「／」だけ（半角の「/」は「10/21」のような日付に使われるため）。
function dropEmptyFields(line: string): string {
  return line
    .split(/\s*／\s*/)
    .filter((part) => {
      const m = part.match(/^[^:：]{1,10}[:：]\s*(.*)$/);
      return m ? !emptyValue(m[1]) : !emptyValue(part);
    })
    .join('／');
}

// 見出しの中身を、1行1件の引き継ぎ項目にする（箇条書きの記号・番号・チェック欄を落とす）。
function itemsOf(section: string): string[] {
  const out: string[] = [];
  for (const raw of section.split('\n')) {
    let line = raw.trim();
    if (!line) continue;
    // 済みの ToDo は引き継がない
    if (/^[-*・]?\s*\[[xX✓]\]/.test(line)) continue;
    line = line
      .replace(/^[-*・•]\s*/, '')
      .replace(/^\[\s?\]\s*/, '')
      .replace(/^\d+[.．)、]\s*/, '')
      .trim();
    // 「持ち越す議題：〜」のような見出し付きの行は、中身が空なら落とす
    const labeled = line.match(/^([^:：]{1,10})[:：]\s*(.*)$/);
    if (labeled && emptyValue(labeled[2])) continue;
    line = dropEmptyFields(line);
    if (emptyValue(line)) continue;
    out.push(line);
  }
  return out;
}

const DATE_IN_LINE = /(\d{4}\s*[/\-.年]\s*)?\d{1,2}\s*[/月]\s*\d{1,2}/;

/** 議事録の「■ 次回会議」から次回の開催日時を読む（「日時：10/21 18:00〜」→「10/21 18:00〜」）。無ければ空文字。 */
export function nextMeetingDate(next: string): string {
  for (const raw of next.split('\n')) {
    const line = raw.trim().replace(/^[-*・•]\s*/, '');
    if (!DATE_IN_LINE.test(line) || line.includes('要確認')) continue;
    const labeled = line.match(/^(?:次回)?(?:日時|日程|開催日時?)\s*[:：]\s*(.*)$/);
    return (labeled ? labeled[1] : line).trim();
  }
  return '';
}

/** 前回の議事録から、次回の「予定していた議題・レジュメ」の下書きを作る。 */
export function buildNextAgenda(input: NextAgendaInput): string {
  const groups: { heading: string; items: string[] }[] = [
    {
      heading: '前回話し合えなかった議題',
      items: itemsOf(input.agenda)
        .filter((l) => /[（(]未実施[）)]/.test(l))
        .map((l) => l.replace(/\s*[（(]未実施[）)]\s*/, '').trim()),
    },
    {
      heading: '前回の決定事項の進捗確認',
      items: input.decisions
        .filter((d) => d.title.trim())
        .map((d) => {
          // 担当・期限が【要確認】のままなら出さない（「期限：【要確認】」を引き継いでも役に立たない）
          const meta = [
            !emptyValue(d.owner) && `担当：${d.owner.trim()}`,
            !emptyValue(d.due) && `期限：${d.due.trim()}`,
          ].filter(Boolean).join('／');
          const head = meta ? `${d.title}（${meta}）` : d.title;
          // 件名だけでは何を決めたか分からないので、内容と理由・背景も添える（件名と同じ・未記入なら省く）
          const one = (v?: string) => (v ?? '').replace(/\s+/g, ' ').trim();
          const detail = one(d.detail);
          const reason = one(d.reason);
          const extra = [
            detail && detail !== d.title.trim() && !emptyValue(detail) && `      内容：${detail}`,
            reason && !emptyValue(reason) && `      理由・背景：${reason}`,
          ].filter(Boolean);
          return [head, ...extra].join('\n');
        }),
    },
    { heading: '継続審議・保留', items: itemsOf(input.pending) },
    { heading: 'ToDo の確認', items: itemsOf(input.todos) },
    {
      heading: '前回決めた持ち越し・準備事項',
      // 開催日時の行は会議情報の「開催日時」に入れるので、ここには並べない
      items: itemsOf(input.next).filter((l) => !(DATE_IN_LINE.test(l) && /^(?:次回)?(?:日時|日程|開催日時?)/.test(l))),
    },
  ].filter((g) => g.items.length > 0);

  const from = [shortDate(input.date), input.title].filter(Boolean).join(' ');
  const lines = [`【前回${from ? `（${from}）` : ''}からの引き継ぎ】`];
  if (input.minutesId) lines.push(`前回の議事録：${minutesHref(input.minutesId)}`);
  if (groups.length === 0) {
    lines.push('引き継ぐ項目はありませんでした。');
  } else {
    groups.forEach((g, i) => {
      lines.push(`${i + 1}. ${g.heading}`);
      for (const it of g.items) lines.push(`   ・${it}`);
    });
  }
  lines.push('', CURRENT_HEAD);
  const repeated = input.repeatAgenda ? currentAgendaOf(input.repeatAgenda) : '';
  lines.push(repeated ? `${repeated}\n` : '');
  return lines.join('\n');
}

/**
 * 事前共有の議題から「今回の議題」の部分だけを取り出す（前回からの引き継ぎは除く）。
 * 「【今回の議題】」の見出しが無い議題は、全体を今回の議題とみなす。
 */
export function currentAgendaOf(agenda: string): string {
  const at = agenda.indexOf(CURRENT_HEAD);
  const body = at >= 0 ? agenda.slice(at + CURRENT_HEAD.length) : agenda;
  return body.replace(/^\s*\n/, '').replace(/\s+$/, '');
}

/**
 * 事前共有のカードに出す議題の要約（先頭 max 行）。
 * 次回の下書き（buildNextAgenda）から作った議題は、今回の議題を先に出し、
 * 前回からの引き継ぎは「前回からの引き継ぎ N件」の1行にまとめる（見出しだけでカードが埋まらないように）。
 */
export function agendaPreview(agenda: string, max = 3): string[] {
  const notHeading = (l: string) => !/^【.*】$/.test(l);
  const at = agenda.indexOf(CURRENT_HEAD);
  if (at < 0 || !agenda.slice(0, at).includes(CARRY_HEAD)) return itemsOf(agenda).filter(notHeading).slice(0, max);
  const current = itemsOf(agenda.slice(at + CURRENT_HEAD.length)).filter(notHeading);
  const carried = agenda.slice(0, at).split('\n').filter((l) => /^\s*・/.test(l)).length;
  if (carried === 0) return current.slice(0, max);
  return [...current.slice(0, max - 1), `前回からの引き継ぎ ${carried}件`];
}
