// ヘルプデスクの「研修」タブに並べる研修動画・資料（components/TrainingBrowser.tsx）。
// 給与アプリ（Color HRM）の「研修動画/資料」（lessons テーブル）から写した（2026-12-14 時点）。
//   ・Color の URL に混じっていた「\」（GAS から移したときの名残。Color ではリンク切れ）は取り除いた
//   ・Color のリンクが開けなかった資料のうち、ドライブ「智翔館事務」に写しがあったものは写しのリンクにした
//     （No.20 コピー機使用について、No.25 お客様からの金銭受領方法＝「金品管理」、No.28 2階サイネージ更新手順）
//   ・写しも見つからなかった No.18・No.19 は資料なし（pending に理由）
//   ・Color の YELLOW共通「テスト」は試しの登録なので写していない
// 動画はすべて YouTube（智翔館tube の限定公開など）。ID（11文字）だけを持ち、URL は youtubeWatchUrl / youtubeEmbedUrl で作る。
// ★研修を足すときは、course（下の TRAINING_COURSES のどれか）と、その中の通し番号 no を付ける。
// 受講チェック（v1.57.0）：動画はこの画面で8割以上再生、資料は［資料を開く］を押す、動画も資料も無い研修は［確認しました］で済みになる。
//   研修の中の項目をすべて済ませると、その研修にチェックが付く。記録は Supabase（supabase/migrations/0011_training.sql）。
//   CB研のすべてにチェックが付くと、リフレクションを出せる（項目は下の REFLECTION_FIELDS）。
//   Color の研修項目・受講記録（training_progress）の移行はまだ。

// ★テスト（node の型除去）から読むので、ほかの lib は import しない。検索のそろえ方は manualSearch.ts。

// reflection：すべての研修にチェックが付いたら、リフレクション（振り返り）を出せる研修か。
export const TRAINING_COURSES = [
  {
    id: 'cb',
    label: '智翔館ベーシック研修（CB研）',
    desc: '新しく仲間になった全員が受講するスタートアップ研修（研修項目：GREEN 共通）。おはよう勉強会講師は No.1〜7',
    reflection: true,
  },
  {
    id: 'blue',
    label: '総会・方針共有',
    desc: 'BLUE 共通「総会参加 または 経営計画発表会参加」の動画',
    reflection: false,
  },
] as const;

export type TrainingCourseId = (typeof TRAINING_COURSES)[number]['id'];

export type TrainingVideo = {
  youtubeId: string; // YouTube の動画ID（11文字）
  label?: string; // 1つの研修に動画が2本以上あるときの見出し
  duration?: string; // 長さ（例：1:22）。分からないときは付けない
};

export type TrainingDocKind = 'doc' | 'slide' | 'sheet' | 'web' | 'form';

export type TrainingDoc = {
  href: string;
  kind: TrainingDocKind;
  label?: string; // 研修の題名と資料名が違うとき
};

export type TrainingLesson = {
  id: string;
  course: TrainingCourseId;
  no: number;
  title: string;
  note?: string; // Color の「メモ」
  videos: TrainingVideo[];
  docs: TrainingDoc[];
  pending?: string; // 動画・資料が無いときに出す一言
};

const gdoc = (id: string): string => `https://docs.google.com/document/d/${id}/edit`;
const gslide = (id: string): string => `https://docs.google.com/presentation/d/${id}/edit`;
const gsheet = (id: string): string => `https://docs.google.com/spreadsheets/d/${id}/edit`;

export const TRAINING_LESSONS: TrainingLesson[] = [
  {
    id: 'cb-01', course: 'cb', no: 1, title: 'ベーシック研修の意義と目的',
    note: '新しく仲間になった全員が受講する大切なスタートアップ研修。No.1〜4はおはよう勉強会講師も必須',
    videos: [],
    docs: [{ kind: 'doc', href: gdoc('1RNjEH0bEmVp-UgoB6S96Rkiq8X7ZIs4Z3v-XHw6GfdU') }],
  },
  {
    id: 'cb-02', course: 'cb', no: 2, title: '智翔館の理念',
    note: '2025年5月に新しい理念へ。資料を参照（映像は更新前）',
    videos: [{ youtubeId: '8UuFFu2jiOE', duration: '1:22' }],
    docs: [{ kind: 'slide', href: gslide('1tVTrV1zlrGcnexdP63hSxM55GUl24w53gjP-PaF9fmQ') }],
  },
  {
    id: 'cb-03', course: 'cb', no: 3, title: '生徒対応は最優先（教育コミュニケーション入門）',
    videos: [
      { youtubeId: 'oBtXIQRXoqA', label: '生徒への対応', duration: '0:34' },
      { youtubeId: 'RBkP5qu0_Ls', label: '来客への対応', duration: '0:37' },
    ],
    docs: [{ kind: 'sheet', href: gsheet('190c-hocUancU0a4AC_-_Y2irwzmZc2bEfTDUKmamIGo') }],
  },
  {
    id: 'cb-04', course: 'cb', no: 4, title: '生徒登校時の挨拶の仕方',
    note: '笑顔・目を見て・名前を呼んでから。二言挨拶を実践',
    videos: [{ youtubeId: 'zLmoUV5YzG8', duration: '0:20' }],
    docs: [],
  },
  {
    id: 'cb-05', course: 'cb', no: 5, title: '体験生へのウェルカム対応 解説資料',
    videos: [],
    docs: [{ kind: 'doc', href: gdoc('1_z9HlRq8WZ7dOkSzoVRGvgmVkOE7B6oUKegIvP-4CIw') }],
  },
  {
    id: 'cb-06', course: 'cb', no: 6, title: '教育コミュニケーション講座 入門課程',
    note: 'リフレクションは動画内のQRコードから提出',
    videos: [{ youtubeId: 'UjhGhOJ-m3g', duration: '1:10' }],
    docs: [],
  },
  {
    id: 'cb-07', course: 'cb', no: 7, title: 'コンプライアンス研修① 生徒への接し方・セクハラ防止',
    note: 'おはよう勉強会講師はここまで受講',
    videos: [{ youtubeId: 'B9pQX_P1EdE', duration: '3:05' }],
    docs: [{ kind: 'doc', href: gdoc('1ViG4ofXV3eFGZFagAbY6rM0Cf-6HdwXfY0lH4lIzVkA') }],
  },
  {
    id: 'cb-08', course: 'cb', no: 8, title: 'コンプライアンス研修② 個人情報・機密情報・SNS',
    videos: [],
    docs: [{ kind: 'doc', href: gdoc('1435jwxM-TKHUEHJYdLDB9cuv-SxJxbTWcsokrA9y81U') }],
  },
  {
    id: 'cb-09', course: 'cb', no: 9, title: 'LINE WORKS プロフィール設定',
    note: '顔写真を設定してください',
    videos: [],
    docs: [{ kind: 'web', href: 'https://help.worksmobile.com/ja/getting-started-guides/profile-and-preferences/', label: 'LINE WORKS ヘルプ' }],
  },
  {
    id: 'cb-10', course: 'cb', no: 10, title: 'LINE WORKS アンケート回答',
    note: '興味・経歴などのアンケートに回答。最後の顔写真はLINE WORKSと同じでOK',
    videos: [],
    docs: [{ kind: 'form', href: 'https://works.do/IIRdxpX', label: 'アンケートに回答する' }],
  },
  {
    id: 'cb-11', course: 'cb', no: 11, title: '佐世保駅前校 開校業務マニュアル',
    note: '各校は自校に置き換えて',
    videos: [{ youtubeId: 'yPXHAWIFpfc', duration: '2:47' }],
    docs: [{ kind: 'slide', href: gslide('16IKA4HlU-4mzCIVo1sXxFcDJ9p0wIlb_hglxSTFC5EQ') }],
  },
  {
    id: 'cb-12', course: 'cb', no: 12, title: '清掃マニュアル',
    note: '教室の環境美化を意識する',
    videos: [],
    docs: [],
    pending: '資料は各教室で確認してください',
  },
  {
    id: 'cb-13', course: 'cb', no: 13, title: 'トイレ掃除マニュアル',
    videos: [{ youtubeId: '3HwsTPR89Ko', duration: '0:36' }],
    docs: [],
  },
  {
    id: 'cb-14', course: 'cb', no: 14, title: 'ゴミ出しマニュアル',
    note: '各校のゴミ分別ルールを確認',
    videos: [{ youtubeId: 'fACVtnWw4CI', duration: '0:33' }],
    docs: [],
  },
  {
    id: 'cb-15', course: 'cb', no: 15, title: '出退勤打刻WEB画面の起動',
    note: '勤務選択校舎を必ず確認',
    videos: [{ youtubeId: 'MUWxYwzX_Pc', duration: '0:24' }],
    docs: [{ kind: 'doc', href: gdoc('1JZOPawFD1eLFv0HmYnmXes0W8qhqd6n7i7mTLUFRiQk') }],
  },
  {
    id: 'cb-16', course: 'cb', no: 16, title: '駅前校 閉館業務マニュアル',
    note: '各校は自校に置き換えて',
    videos: [],
    docs: [{ kind: 'slide', href: gslide('1JGL0KTN_wtCyWc6dlO10VyiYbvqB8ERQ70JIzXcZoh8') }],
  },
  {
    id: 'cb-17', course: 'cb', no: 17, title: '電話対応マニュアル',
    note: '3コール以内・メモを取り復唱',
    videos: [{ youtubeId: 'vQ18G7728Qk', duration: '0:31' }],
    docs: [{ kind: 'slide', href: gslide('1c1hhHir17KK7f8_oQdrwCFug9BTP3covJv_Kccr2B18') }],
  },
  {
    id: 'cb-18', course: 'cb', no: 18, title: 'つきいち改善 ビフォーアフタールール',
    note: '期日を守りましょう',
    videos: [],
    docs: [],
    pending: '資料は準備中です',
  },
  {
    id: 'cb-19', course: 'cb', no: 19, title: '備品管理について',
    videos: [],
    docs: [],
    pending: '資料は準備中です',
  },
  {
    id: 'cb-20', course: 'cb', no: 20, title: 'コピー機使用について',
    videos: [],
    docs: [{ kind: 'doc', href: gdoc('1K1BsxtvPP6-Ynu0JPVb41qpHDeCYAlSj0MNWLDkTTe8') }],
  },
  {
    id: 'cb-21', course: 'cb', no: 21, title: 'コピー機不調の対応方法',
    note: '問合せ先はコピー機に貼付',
    videos: [{ youtubeId: '0F0VTms_MoU', duration: '0:43' }],
    docs: [],
  },
  {
    id: 'cb-22', course: 'cb', no: 22, title: 'ゆうメール・普通郵便・宅配便手順',
    videos: [],
    docs: [{ kind: 'doc', href: gdoc('1jyQyWhyNWXzpK0BEe54M0fqcsz5_odwy5nCwt6sdIaU') }],
  },
  {
    id: 'cb-23', course: 'cb', no: 23, title: 'シュレッダー処理について',
    note: 'ホッチキスに注意',
    videos: [{ youtubeId: 'THV7dcxnqx8', duration: '0:44' }],
    docs: [],
  },
  {
    id: 'cb-24', course: 'cb', no: 24, title: 'のぼりについて',
    videos: [{ youtubeId: 'Th16A4qQMpY', duration: '0:34' }],
    docs: [],
  },
  {
    id: 'cb-25', course: 'cb', no: 25, title: 'お客様からの金銭受領方法',
    videos: [],
    docs: [{ kind: 'doc', href: gdoc('1vY04T56l7GKaLa8TUZ3yKXbHz7Z7h97Hu2R7RDZeANo'), label: '金品管理' }],
  },
  {
    id: 'cb-26', course: 'cb', no: 26, title: '裏紙（再生紙）利用について',
    note: '名前があるものはカット、個人情報はシュレッダー',
    videos: [{ youtubeId: 'ykCWuBZiKxg', duration: '0:38' }],
    docs: [],
  },
  {
    id: 'cb-27', course: 'cb', no: 27, title: '1階サイネージ スライド変更方法（駅前校）',
    note: '駅前校スタッフのみ',
    videos: [],
    docs: [{ kind: 'doc', href: gdoc('1aV8B38wL_CLrEe5hKLHhny9nLqhlMXFlW3cnytP6W-o') }],
  },
  {
    id: 'cb-28', course: 'cb', no: 28, title: '2階サイネージ 更新手順（駅前校）',
    note: '駅前校スタッフのみ',
    videos: [],
    docs: [{ kind: 'doc', href: gdoc('12ffFJXEldset0GrPuzLZHWtwXzWOKx5tVosv6ovjaYU') }],
  },
  {
    id: 'cb-29', course: 'cb', no: 29, title: '大判印刷（A1印刷）手順',
    note: '駅前校スタッフのみ',
    videos: [],
    docs: [{ kind: 'slide', href: gslide('1s0CSXjw2UzuJ4V2R0gOdsGwljUjaTo-FcxR98wAeMXw') }],
  },
  {
    id: 'cb-30', course: 'cb', no: 30, title: '職員休憩スペースの利用',
    note: 'エアコンの消し忘れに注意',
    videos: [{ youtubeId: 'CmCC-CBpT3E', duration: '0:29' }],
    docs: [],
  },
  {
    id: 'blue-01', course: 'blue', no: 1, title: '2026年度方針共有 －智翔館総会－',
    videos: [{ youtubeId: 'JxMweVgufg8' }],
    docs: [],
  },
];

export const DOC_KIND_LABEL: Record<TrainingDocKind, string> = {
  doc: 'ドキュメント',
  slide: 'スライド',
  sheet: 'スプレッドシート',
  web: 'Webページ',
  form: 'アンケート',
};

export function youtubeWatchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}

// 画面の中で再生する。youtube-nocookie は再生するまで追跡用のクッキーを置かない。
export function youtubeEmbedUrl(id: string): string {
  return `https://www.youtube-nocookie.com/embed/${id}?rel=0`;
}

export type TrainingKindFilter = 'all' | 'video' | 'doc';

export function matchesKind(l: TrainingLesson, kind: TrainingKindFilter): boolean {
  if (kind === 'video') return l.videos.length > 0;
  if (kind === 'doc') return l.docs.length > 0;
  return true;
}

// 検索の対象にする文：番号・題名・メモ・資料名・研修の名前・種類（「動画」「資料」でも探せる）。
// 画面では manualSearch.ts の normalizeForSearch でそろえてから、言葉（splitQuery）をすべて含むかを見る。
export function trainingSearchText(l: TrainingLesson, courseLabel: string): string {
  return [
    `No.${l.no} No${l.no}`,
    l.title,
    l.note ?? '',
    l.pending ?? '',
    courseLabel,
    ...l.videos.map((v) => v.label ?? ''),
    ...l.docs.map((d) => `${d.label ?? ''} ${DOC_KIND_LABEL[d.kind]}`),
    l.videos.length > 0 ? '動画 ビデオ 再生' : '',
    l.docs.length > 0 ? '資料' : '',
  ].join(' ');
}

// ============================================================
// 受講チェック（画面・API・テストで共通に使う決まり）
// ============================================================

/** 動画は、長さのこの割合以上の秒を再生したら済み（飛ばした所は数えない）。 */
export const VIDEO_DONE_RATIO = 0.8;
/** 動画の長さの上限（これより長い値は受け付けない）。 */
export const VIDEO_MAX_SECONDS = 6 * 60 * 60;

export type TrainingItemDone = { done: boolean; watched?: number; duration?: number };
/** 受講の記録。キーは progressKey（研修の id と項目）。 */
export type TrainingProgressMap = Record<string, TrainingItemDone>;

export const progressKey = (lessonId: string, item: string): string => `${lessonId}|${item}`;

export function findLesson(id: string): TrainingLesson | undefined {
  return TRAINING_LESSONS.find((l) => l.id === id);
}

/** 研修を済ませるのに要る項目。動画1本ずつ（v:動画ID）、資料1つずつ（d:番号）。どちらも無い研修は「確認しました」（confirm）。 */
export function lessonItems(l: TrainingLesson): string[] {
  const items = [...l.videos.map((v) => `v:${v.youtubeId}`), ...l.docs.map((_, i) => `d:${i}`)];
  return items.length > 0 ? items : ['confirm'];
}

export function isLessonItem(l: TrainingLesson, item: string): boolean {
  return lessonItems(l).includes(item);
}

export function lessonDone(l: TrainingLesson, p: TrainingProgressMap): boolean {
  return lessonItems(l).every((item) => p[progressKey(l.id, item)]?.done === true);
}

export function courseProgress(courseId: TrainingCourseId, p: TrainingProgressMap): { done: number; total: number; left: TrainingLesson[] } {
  const lessons = TRAINING_LESSONS.filter((l) => l.course === courseId);
  const left = lessons.filter((l) => !lessonDone(l, p));
  return { done: lessons.length - left.length, total: lessons.length, left };
}

/** 「1:22」「39:14」「1:02:03」→ 秒。読めなければ null。 */
export function durationToSeconds(text: string | undefined): number | null {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec((text ?? '').trim());
  if (!m) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/**
 * 済みの判定に使う動画の長さ（秒）。lib の長さ（Color の値）があればそれを使い、無いときだけ画面（YouTube の再生器）が伝えた長さを使う。
 * 画面の値だけに頼ると、短い長さを送れば済みにできてしまうため。
 */
export function videoDuration(v: TrainingVideo, reported: number): number {
  const known = durationToSeconds(v.duration);
  if (known && known > 0) return known;
  const r = Math.floor(Number(reported));
  return Number.isFinite(r) && r > 0 && r <= VIDEO_MAX_SECONDS ? r : 0;
}

export function videoDone(watched: number, duration: number): boolean {
  return duration > 0 && watched >= Math.ceil(duration * VIDEO_DONE_RATIO);
}

/** 再生した秒を合わせる（重なりを除き、0〜長さの範囲の整数だけ、小さい順）。 */
export function mergeSeconds(a: readonly number[], b: readonly unknown[], duration: number): number[] {
  const max = duration > 0 ? duration : VIDEO_MAX_SECONDS;
  const set = new Set<number>();
  for (const n of [...a, ...b]) {
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max) set.add(n);
  }
  return [...set].sort((x, y) => x - y);
}

// ============================================================
// リフレクション（LINE WORKS の掲示板「研修リフレクションレポート」のテンプレートと同じ項目）
// ============================================================

export const REFLECTION_FIELDS = [
  { key: 'summary', label: '研修内容（概要）', hint: '例：生徒対応・基本運営をインプットし、1人で運営できるようになる' },
  { key: 'learnings', label: '気づき、学び、アイデア、仲間に伝えたい情報', hint: '' },
  { key: 'actions', label: '行動、実行すること、やってみたいこと', hint: '' },
] as const;

export type ReflectionFieldKey = (typeof REFLECTION_FIELDS)[number]['key'];
export const REFLECTION_MAX = 2000;

export type ReflectionInput = { trainingDate: string } & Record<ReflectionFieldKey, string>;

export type Reflection = ReflectionInput & {
  courseId: TrainingCourseId;
  trainingName: string;
  submittedAt: string;
  updatedAt: string;
};

/** YYYY-MM-DD の日付として正しいか（2020年〜明日まで）。 */
export function isReflectionDate(v: string, now: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return false;
  return d.getTime() >= Date.UTC(2020, 0, 1) && d.getTime() <= now.getTime() + 2 * 86400000;
}

export function validateReflection(body: unknown): { ok: true; value: ReflectionInput } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const trainingDate = String(b.trainingDate ?? '').trim();
  if (!isReflectionDate(trainingDate)) return { ok: false, error: '研修日を正しく入れてください。' };
  const value = { trainingDate } as ReflectionInput;
  for (const f of REFLECTION_FIELDS) {
    const text = String(b[f.key] ?? '').replace(/\r\n?/g, '\n').trim();
    if (!text) return { ok: false, error: `「${f.label}」を書いてください。` };
    if (text.length > REFLECTION_MAX) return { ok: false, error: `「${f.label}」は${REFLECTION_MAX}字までです。` };
    value[f.key] = text;
  }
  return { ok: true, value };
}

// ============================================================
// 受講状況の一覧（管理者向け）
// ============================================================

export type ProgressRow = { email: string; userName: string; campus: string; lessonId: string; item: string; done: boolean; updatedAt: string };

export type TrainingUserSummary = {
  email: string;
  name: string;
  campus: string;
  courses: Record<TrainingCourseId, { done: number; total: number }>;
  lastAt: string; // いちばん新しい記録
  reflections: Reflection[];
};

/** 受講の記録とリフレクションを、人ごとにまとめる（最近の人が上）。 */
export function summarizeUsers(rows: readonly ProgressRow[], reflections: readonly (Reflection & { email: string; userName: string; campus: string })[]): TrainingUserSummary[] {
  const byEmail = new Map<string, { name: string; campus: string; lastAt: string; p: TrainingProgressMap; refl: Reflection[] }>();
  const get = (email: string) => {
    let u = byEmail.get(email);
    if (!u) byEmail.set(email, (u = { name: '', campus: '', lastAt: '', p: {}, refl: [] }));
    return u;
  };
  const touch = (u: { name: string; campus: string; lastAt: string }, name: string, campus: string, at: string) => {
    if (at >= u.lastAt) {
      u.lastAt = at;
      if (name) u.name = name;
      if (campus) u.campus = campus;
    }
  };
  for (const r of rows) {
    const u = get(r.email);
    if (r.done) u.p[progressKey(r.lessonId, r.item)] = { done: true };
    touch(u, r.userName, r.campus, r.updatedAt);
  }
  for (const r of reflections) {
    const u = get(r.email);
    const { email: _e, userName, campus, ...rest } = r;
    u.refl.push(rest);
    touch(u, userName, campus, r.updatedAt);
  }
  return [...byEmail.entries()]
    .map(([email, u]) => ({
      email,
      name: u.name || email,
      campus: u.campus,
      courses: Object.fromEntries(
        TRAINING_COURSES.map((c) => {
          const cp = courseProgress(c.id, u.p);
          return [c.id, { done: cp.done, total: cp.total }];
        }),
      ) as TrainingUserSummary['courses'],
      lastAt: u.lastAt,
      reflections: u.refl,
    }))
    .sort((a, b) => (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0));
}

/**
 * 受講状況の一覧（全員の進み具合とリフレクション）を見られる人：管理部門と、ロールが管理者の人。
 * スタッフ（講師・アルバイト）は見られない。adminCampus は lib/core/staff.ts の ADMIN_CAMPUS を渡す。
 */
export function canViewTrainingStatus(who: { campus: string; role?: string } | null | undefined, adminCampus: string): boolean {
  if (!who || who.role === 'teacher') return false;
  return who.campus === adminCampus || who.role === 'admin';
}
