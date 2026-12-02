// 門配のスキマバイト募集：型と計算（応募画面・門配管理・API で共通。サーバ／ブラウザどちらからも使う）。
//
// 流れ：
//   インスタ「スキマバイト募集中。採用LINEに登録して『スキマバイト』と送ってね」
//   → 採用LINEの応答メッセージのリンクから、LINEの中で応募画面（/sukima。LIFF）を開く
//   → 門配管理の今後の門配（予定）から出られる回を選んで応募（LINE のアカウントで本人を確かめる）
//   → 本人のトークから採用LINEへ「【門配スキマ応募】…」が届く（担当はチャットで気づき、そのまま返信できる）
//   → 門配管理の「スキマ応募」で［担当にする］→ 門配の担当欄と門配スタッフの名簿に入る
//
// 募集に出す門配：すでに予定が立っている門配に、追加で人を募集する（人事、2026-11-30）。
//   ＝ 今後の門配のうち、中止でも報告済みでもなく、募集を締め切っていないもの全部。
// 学校名は出す（人事、2026-11-30）。

// model.ts からは型だけを読む（npm test は node の型の取り除きで動かすため、値の import は拡張子が要る。
// 曜日と開始時刻の読み方は model.ts の weekOf・timeRange と同じ）
import type { MonpaiRecord } from './model';

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
function weekOf(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}
/** 「16:00-17:00」「15:15-」→ 始まりの分。読めなければ null。 */
function startMinutes(t: string): number | null {
  const m = /(\d{1,2})[:：](\d{2})/.exec(t || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// ---- 募集の文言（ここを直すと、応募画面・インスタ・LINE の文がそろって変わる） ----------------

export const SUKIMA_COPY = {
  title: 'スキマバイト｜校門前のチラシ配布',
  lead: '下校の時間に、中学校・小学校の校門の前で、塾のチラシを手渡しするお仕事です。1回だけでも応募できます。',
  wage: '時給1,087円',
  // 移動費・通勤費は毎回プラス100円を必ず支給する（人事、2026-12-02）
  transport: '移動費・通勤費として毎回100円をプラス支給',
  // 勤務は1時間単位（人事、2026-12-02）。配布が早く終わったときは、残りの時間で清掃などの軽作業をしてもらう
  length: '1回1時間',
  lightWork: '早く配り終わったときは、残りの時間で教室の清掃などの軽作業をお願いします',
  contact: '応募のあと、担当から採用LINEのトークで連絡します（受付：平日10:00〜17:00、1日以内に返信）。',
  lineId: '@271yqsvj',
  lineAddUrl: 'https://line.me/R/ti/p/@271yqsvj',
  keyword: 'スキマバイト',
  hashtags: ['#スキマバイト', '#佐世保バイト', '#単発バイト', '#大学生バイト', '#智翔館'],
} as const;

/** 応募画面に出すのは、今日から leadDays 日後〜 horizonDays 日後までの門配。 */
export const SUKIMA_LEAD_DAYS = 1;
export const SUKIMA_HORIZON_DAYS = 35;
/** 1回の応募で選べる門配の数 */
export const SUKIMA_MAX_PICK = 10;

export const ENTRY_STATUSES = ['応募', '担当', '見送り', '取消'] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

/** 応募画面に出す門配（担当・部数・配布物は出さない）。 */
export type SukimaSlot = {
  id: string; // monpai_records.id
  date: string; // YYYY-MM-DD
  week: string;
  time: string; // 例 16:00-16:45（空なら「時間は連絡します」）
  district: string;
  school: string;
};

export type SukimaPerson = {
  lineUserId: string;
  lineName: string;
  name: string;
  kana: string;
  affiliation: string;
  phone: string;
  note: string;
  createdAt: string;
  updatedAt: string;
};

export type SukimaEntry = {
  id: string;
  lineUserId: string;
  recordId: string;
  date: string;
  time: string;
  district: string;
  school: string;
  message: string;
  status: EntryStatus;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
};

// ---- 日付 -----------------------------------------------------------------

/** YYYY-MM-DD に日数を足す。 */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** from〜to（YYYY-MM-DD）に入る月（YYYY-MM）の一覧。 */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let m = from.slice(0, 7);
  const last = to.slice(0, 7);
  while (m <= last && out.length < 24) {
    out.push(m);
    const [y, mo] = m.split('-').map(Number);
    m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  }
  return out;
}

/** 応募画面に出す期間（today からの日数は環境変数で変えられる。lib/monpai/sukimaStore.ts） */
export function slotWindow(today: string, leadDays = SUKIMA_LEAD_DAYS, horizonDays = SUKIMA_HORIZON_DAYS) {
  return { from: addDays(today, leadDays), to: addDays(today, horizonDays) };
}

// ---- 募集に出す門配 ---------------------------------------------------------

/**
 * 今後の門配のうち、募集に出すもの。中止・報告済み・締め切り・期間外は出さない。日付と時間の順。
 * 同じ日・同じ学校・同じ時間の門配が2行あれば（担当を分けて入れた場合など）1つにまとめる。
 */
export function openSlots(
  records: MonpaiRecord[],
  closed: Set<string>,
  window: { from: string; to: string },
): SukimaSlot[] {
  const seen = new Set<string>();
  return records
    .filter((r) => r.status === '予定' && r.done == null && r.date >= window.from && r.date <= window.to && !closed.has(r.id))
    .sort((a, b) => a.date.localeCompare(b.date) || startOf(a.time) - startOf(b.time) || a.school.localeCompare(b.school, 'ja'))
    .filter((r) => {
      const k = `${r.date}|${r.school}|${r.time}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((r) => ({ id: r.id, date: r.date, week: weekOf(r.date), time: r.time, district: r.district, school: r.school }));
}

const startOf = (t: string) => startMinutes(t) ?? 24 * 60;

/** 「12/3（水）」 */
export function dayLabel(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return `${m}/${d}（${weekOf(date)}）`;
}

/** 「16:00〜16:45」「16:00〜」。読めなければ書いてあるまま、空なら「時間は連絡します」。 */
export function timeLabel(time: string): string {
  const m = /(\d{1,2})[:：](\d{2})(?:\s*[-~〜～－]\s*(\d{1,2})[:：](\d{2}))?/.exec(time || '');
  if (!m) return time.trim() || '時間は連絡します';
  return `${Number(m[1])}:${m[2]}〜${m[3] ? `${Number(m[3])}:${m[4]}` : ''}`;
}

/** 「12/3（水）16:00〜16:45　大野地区・大野中」 */
export function slotLine(s: Pick<SukimaSlot, 'date' | 'time' | 'district' | 'school'>): string {
  return `${dayLabel(s.date)} ${timeLabel(s.time)}　${s.district}地区・${s.school}`;
}

// ---- 担当欄への出し入れ -------------------------------------------------------

/** 名前の空白を落とす（名簿・担当欄は空白なしで書く。model.ts の validateStaff と同じ） */
export const normName = (n: string) => n.replace(/[\s　]+/g, '');

/** 担当欄1つを1人ずつに分ける（「、」などで区切る。名前の中の空白では分けない。model.ts の isMine と同じ） */
const namesOf = (s: string) => (s || '').split(/[、,，・]+/).map(normName).filter(Boolean);

/**
 * 門配の担当欄に人を足す。担当1 → 担当2 の空いているほうへ。両方埋まっていれば担当2に「、」でつなぐ
 * （「中山、松田」の2人書きは、model.ts の staffNames・isMine が1人ずつに分けて読む）。
 * すでに入っていれば null（変えない）。
 */
export function addToStaff(r: Pick<MonpaiRecord, 'staff1' | 'staff2'>, name: string): { staff1: string; staff2: string } | null {
  const n = normName(name);
  // 同じ名前が入っていれば変えない（姓だけ「松田」が入っていても、別の人かもしれないので足す）
  if (!n || [...namesOf(r.staff1), ...namesOf(r.staff2)].includes(n)) return null;
  if (!r.staff1.trim()) return { staff1: n, staff2: r.staff2 };
  if (!r.staff2.trim()) return { staff1: r.staff1, staff2: n };
  return { staff1: r.staff1, staff2: `${r.staff2}、${n}` };
}

/** 担当欄から人を外す（2人書きの中からも外す）。入っていなければ null。 */
export function removeFromStaff(r: Pick<MonpaiRecord, 'staff1' | 'staff2'>, name: string): { staff1: string; staff2: string } | null {
  const n = normName(name);
  const strip = (s: string) => {
    const parts = namesOf(s);
    const kept = parts.filter((p) => p !== n);
    const changed = kept.length !== parts.length;
    return { changed, value: changed ? kept.join('、') : s };
  };
  const a = strip(r.staff1), b = strip(r.staff2);
  if (!a.changed && !b.changed) return null;
  // 担当1が空いたら、担当2の先頭を繰り上げる
  if (!a.value && b.value) {
    const [first, ...rest] = b.value.split('、');
    return { staff1: first, staff2: rest.join('、') };
  }
  return { staff1: a.value, staff2: b.value };
}

// ---- 入力チェック（応募画面） -------------------------------------------------

export type ApplyInput = {
  recordIds: string[];
  name: string;
  kana: string;
  affiliation: string;
  phone: string;
  message: string;
};

export function validateApply(b: Record<string, unknown>): { ok: true; value: ApplyInput } | { ok: false; errors: string[] } {
  const str = (k: string, max: number) => String(b[k] ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
  const errors: string[] = [];
  const ids = Array.isArray(b.recordIds) ? Array.from(new Set(b.recordIds.map((x) => String(x).trim()).filter(Boolean))) : [];
  if (!ids.length) errors.push('出られる回を1つ以上選んでください。');
  if (ids.length > SUKIMA_MAX_PICK) errors.push(`1回の応募で選べるのは${SUKIMA_MAX_PICK}回までです。`);
  if (ids.some((x) => !/^[0-9a-f-]{8,40}$/i.test(x))) errors.push('選んだ回が正しくありません。画面を開き直してください。');
  const name = str('name', 30).replace(/[\s　]+/g, ' ');
  if (normName(name).length < 2) errors.push('お名前（フルネーム）を入力してください。');
  const kana = str('kana', 40);
  const affiliation = str('affiliation', 60);
  if (!affiliation) errors.push('所属（大学名・学年、または「社会人」など）を入力してください。');
  const phone = str('phone', 20).replace(/[ー－‐−]/g, '-').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (phone && !/^[0-9+\-() ]{10,16}$/.test(phone)) errors.push('電話番号は数字で入力してください（空でもかまいません）。');
  const message = String(b.message ?? '').trim().slice(0, 300);
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { recordIds: ids, name, kana, affiliation, phone, message } };
}

// ---- 文面 -----------------------------------------------------------------

/** 応募したとき、本人のトークから採用LINEへ送る文（担当がチャットで気づけるように）。 */
export function applyMessage(name: string, affiliation: string, slots: Pick<SukimaSlot, 'date' | 'time' | 'district' | 'school'>[], message = ''): string {
  const lines = [
    '【門配スキマ応募】',
    `${normName(name)}（${affiliation}）です。次の回に応募しました。`,
    ...slots.map((s) => `・${slotLine(s)}`),
  ];
  if (message) lines.push('', message);
  return lines.join('\n').slice(0, 4900);
}

/** 担当にしたあと、採用LINEのチャットで本人に送る文の下書き（人事が見直して送る）。 */
export function confirmMessage(name: string, entries: Pick<SukimaEntry, 'date' | 'time' | 'district' | 'school'>[], staffLoginUrl: string): string {
  return [
    `${normName(name)}さん、門配スキマバイトへの応募ありがとうございます。次の回をお願いすることになりました。`,
    ...entries.map((e) => `・${slotLine(e)} 校門前`),
    '',
    `勤務は${SUKIMA_COPY.length}です（${SUKIMA_COPY.lightWork}）。`,
    '当日の集合場所と持ち物は、前日までにこのトークでお知らせします。',
    '配り終わったら、スタッフ用の画面から配った部数を報告してください。',
    `${staffLoginUrl}`,
    '（所属「スキマバイト」→ご自分の名前 を選んでログインします）',
    '',
    'よろしくお願いします。',
  ].join('\n');
}

/** 見送りのときの文の下書き。 */
export function declineMessage(name: string, entries: Pick<SukimaEntry, 'date' | 'time' | 'district' | 'school'>[]): string {
  return [
    `${normName(name)}さん、門配スキマバイトへの応募ありがとうございます。`,
    ...entries.map((e) => `・${slotLine(e)}`),
    '',
    'こちらの回は人数がそろったため、今回は見送らせてください。',
    'また募集を出しますので、よろしければ「スキマバイト」と送って、ほかの回もご覧ください。',
  ].join('\n');
}

/** インスタのキャプション。応募の入り口は採用LINEだけ（インスタから応募ページにはつながない）。 */
export function instagramCaption(slots: SukimaSlot[], max = 8): string {
  const shown = slots.slice(0, max);
  const districts = Array.from(new Set(slots.map((s) => s.district)));
  return [
    'スキマバイト募集中｜校門前のチラシ配布',
    '',
    '下校の時間に、校門の前で塾のチラシを手渡しするお仕事です。1回だけでもOK。授業や空きコマのスキマに。',
    '',
    `💰 ${SUKIMA_COPY.wage}（${SUKIMA_COPY.transport}）`,
    `⏰ ${SUKIMA_COPY.length}`,
    `📍 佐世保市内（${districts.join('・') || '各地区'}）`,
    '',
    '▼ 近いうちの回',
    ...shown.map((s) => `${dayLabel(s.date)} ${timeLabel(s.time)} ${s.district}・${s.school}`),
    ...(slots.length > shown.length ? [`ほか${slots.length - shown.length}回`] : []),
    '',
    '▼ 応募のしかた',
    `① 採用LINE（${SUKIMA_COPY.lineId}）を友だち追加`,
    '　→ プロフィールのリンクから追加できます',
    `② トークで「${SUKIMA_COPY.keyword}」と送る`,
    '③ 出られる回を選んで応募',
    '',
    SUKIMA_COPY.hashtags.join(' '),
  ].join('\n');
}

/**
 * 採用LINEの友だちへのお知らせ（一斉配信）の文。友だち全員に届くので通数を使う（届く人数ぶん）。
 * 応募や紹介をせかす書き方にせず、「見るだけでも」「気軽に聞いて」と敷居を下げる（人事の方針、2026-11）。
 */
export function lineBroadcastText(slots: SukimaSlot[], max = 5): string {
  const shown = slots.slice(0, max);
  return [
    '【新しく始めました】スキマバイト',
    '校門前のチラシ配布',
    '',
    '下校の時間に、中学校・小学校の校門の前で、塾のチラシを手渡しするお仕事です。',
    `・${SUKIMA_COPY.wage}（${SUKIMA_COPY.transport}）`,
    `・${SUKIMA_COPY.length}（1時間単位）。${SUKIMA_COPY.lightWork}`,
    '・1回だけでもOK。空いている日を選べます',
    ...(shown.length ? ['', '▼ 近いうちの回', ...shown.map((s) => `${dayLabel(s.date)} ${timeLabel(s.time)} ${s.district}・${s.school}`)] : []),
    ...(slots.length > shown.length ? [`ほか${slots.length - shown.length}回`] : []),
    '',
    'メニューの［スキマバイト］を押すと、日にちと場所の一覧が見られます。そのまま応募もできます。',
    '見るだけでも大丈夫です。わからないことは、このトークで気軽に聞いてください（平日10:00〜17:00）。',
  ].join('\n');
}

/** 採用LINEの応答メッセージ（キーワード「スキマバイト」）の文。応答メッセージは通数を使わない。 */
export function lineReplyText(liffUrl: string): string {
  return [
    'スキマバイト（校門前のチラシ配布）の募集です。',
    `${SUKIMA_COPY.wage}（${SUKIMA_COPY.transport}）・${SUKIMA_COPY.length}。1回だけでも応募できます。`,
    '',
    '▼ 募集中の日にちを見て応募する',
    liffUrl,
    '',
    '出られる回を選んで送ると、担当からこのトークで連絡します（平日10:00〜17:00、1日以内）。',
  ].join('\n');
}
