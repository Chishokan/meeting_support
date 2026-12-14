// 研修の受講チェックとリフレクションの置き場（サーバ専用）。表は supabase/migrations/0011_training.sql。
// 決まり（項目・済みの判定・リフレクションの項目）は lib/training.ts。
// 人の見分けはログインで確かめたメールアドレス（lib/core/auth.ts の verifiedEmail）。呼ぶ側が確かめてから渡す。

import { supabaseAdmin } from '@/lib/core/supabase';
import {
  findLesson,
  mergeSeconds,
  progressKey,
  videoDone,
  videoDuration,
  type ProgressRow,
  type Reflection,
  type ReflectionInput,
  type TrainingCourseId,
  type TrainingProgressMap,
} from '@/lib/training';

const PROGRESS = 'training_progress';
const REFLECTIONS = 'training_reflections';

export type Who = { email: string; name: string; campus: string };
export type Fail = { ok: false; reason: string; code?: string; message?: string };

const dbFail = (where: string, err: { message?: string; code?: string } | null): Fail => {
  const code = err?.code ?? '';
  const message = (err?.message ?? '').slice(0, 200);
  console.log('[training]', where, code, message);
  return { ok: false, reason: 'db_error', code, message };
};

const notConfigured: Fail = { ok: false, reason: 'not_configured' };

type ProgressDbRow = {
  lesson_id: string;
  item: string;
  seconds: number[] | null;
  duration: number | null;
  done: boolean | null;
};

function toMap(rows: ProgressDbRow[]): TrainingProgressMap {
  const map: TrainingProgressMap = {};
  for (const r of rows) {
    const key = progressKey(String(r.lesson_id), String(r.item));
    map[key] = r.item.startsWith('v:')
      ? { done: r.done === true, watched: (r.seconds ?? []).length, duration: Number(r.duration ?? 0) }
      : { done: r.done === true };
  }
  return map;
}

/** その人の受講の記録。 */
export async function getProgress(email: string): Promise<{ ok: true; progress: TrainingProgressMap } | Fail> {
  const db = supabaseAdmin();
  if (!db) return notConfigured;
  const { data, error } = await db.from(PROGRESS).select('lesson_id, item, seconds, duration, done').eq('email', email);
  if (error) return dbFail('get', error);
  return { ok: true, progress: toMap((data ?? []) as ProgressDbRow[]) };
}

/**
 * 動画を再生した秒を足す。lib の長さの8割（VIDEO_DONE_RATIO）以上になったら済み。一度済みになったら戻さない。
 * 返すのは、その動画の記録（画面の進み具合の表示に使う）。
 */
export async function recordVideo(
  who: Who,
  lessonId: string,
  youtubeId: string,
  seconds: unknown[],
  reportedDuration: number,
): Promise<{ ok: true; item: { done: boolean; watched: number; duration: number } } | Fail> {
  const db = supabaseAdmin();
  if (!db) return notConfigured;
  const lesson = findLesson(lessonId);
  const video = lesson?.videos.find((v) => v.youtubeId === youtubeId);
  if (!lesson || !video) return { ok: false, reason: 'bad_item' };
  const item = `v:${youtubeId}`;
  const { data, error } = await db
    .from(PROGRESS)
    .select('seconds, duration, done, done_at')
    .eq('email', who.email)
    .eq('lesson_id', lessonId)
    .eq('item', item)
    .maybeSingle();
  if (error) return dbFail('video-read', error);
  const duration = videoDuration(video, reportedDuration) || Number(data?.duration ?? 0);
  const merged = mergeSeconds((data?.seconds as number[] | null) ?? [], seconds, duration);
  const wasDone = data?.done === true;
  const done = wasDone || videoDone(merged.length, duration);
  const now = new Date().toISOString();
  const { error: e2 } = await db.from(PROGRESS).upsert({
    email: who.email,
    lesson_id: lessonId,
    item,
    user_name: who.name,
    campus: who.campus,
    seconds: merged,
    duration,
    done,
    done_at: wasDone ? data?.done_at : done ? now : null,
    updated_at: now,
  });
  if (e2) return dbFail('video-write', e2);
  return { ok: true, item: { done, watched: merged.length, duration } };
}

/** 資料を開いた・「確認しました」を押した。項目が研修に無ければ断る（呼ぶ側で isLessonItem を確かめる）。 */
export async function recordDone(who: Who, lessonId: string, item: string): Promise<{ ok: true } | Fail> {
  const db = supabaseAdmin();
  if (!db) return notConfigured;
  const { data, error } = await db
    .from(PROGRESS)
    .select('done, done_at')
    .eq('email', who.email)
    .eq('lesson_id', lessonId)
    .eq('item', item)
    .maybeSingle();
  if (error) return dbFail('done-read', error);
  const now = new Date().toISOString();
  const { error: e2 } = await db.from(PROGRESS).upsert({
    email: who.email,
    lesson_id: lessonId,
    item,
    user_name: who.name,
    campus: who.campus,
    done: true,
    done_at: data?.done === true && data.done_at ? data.done_at : now,
    updated_at: now,
  });
  return e2 ? dbFail('done-write', e2) : { ok: true };
}

type ReflectionDbRow = {
  email: string;
  course_id: string;
  user_name: string | null;
  campus: string | null;
  training_name: string | null;
  training_date: string | null;
  summary: string | null;
  learnings: string | null;
  actions: string | null;
  submitted_at: string | null;
  updated_at: string | null;
};

function toReflection(r: ReflectionDbRow): Reflection & { email: string; userName: string; campus: string } {
  return {
    email: String(r.email),
    userName: String(r.user_name ?? ''),
    campus: String(r.campus ?? ''),
    courseId: String(r.course_id) as TrainingCourseId,
    trainingName: String(r.training_name ?? ''),
    trainingDate: String(r.training_date ?? ''),
    summary: String(r.summary ?? ''),
    learnings: String(r.learnings ?? ''),
    actions: String(r.actions ?? ''),
    submittedAt: String(r.submitted_at ?? ''),
    updatedAt: String(r.updated_at ?? ''),
  };
}

const REFLECTION_COLS = 'email, course_id, user_name, campus, training_name, training_date, summary, learnings, actions, submitted_at, updated_at';

/** その人のリフレクション（研修ごと）。 */
export async function getReflections(email: string): Promise<{ ok: true; reflections: Reflection[] } | Fail> {
  const db = supabaseAdmin();
  if (!db) return notConfigured;
  const { data, error } = await db.from(REFLECTIONS).select(REFLECTION_COLS).eq('email', email);
  if (error) return dbFail('refl-get', error);
  return {
    ok: true,
    reflections: ((data ?? []) as ReflectionDbRow[]).map((r) => {
      const { email: _e, userName: _n, campus: _c, ...rest } = toReflection(r);
      return rest;
    }),
  };
}

/** リフレクションを出す（出し直すと上書き。最初に出した日時は残す）。済ませたかどうかは呼ぶ側で確かめる。 */
export async function saveReflection(
  who: Who,
  courseId: TrainingCourseId,
  trainingName: string,
  input: ReflectionInput,
): Promise<{ ok: true } | Fail> {
  const db = supabaseAdmin();
  if (!db) return notConfigured;
  const now = new Date().toISOString();
  const { data, error } = await db
    .from(REFLECTIONS)
    .select('submitted_at')
    .eq('email', who.email)
    .eq('course_id', courseId)
    .maybeSingle();
  if (error) return dbFail('refl-read', error);
  const { error: e2 } = await db.from(REFLECTIONS).upsert({
    email: who.email,
    course_id: courseId,
    user_name: who.name,
    campus: who.campus,
    training_name: trainingName,
    training_date: input.trainingDate,
    summary: input.summary,
    learnings: input.learnings,
    actions: input.actions,
    submitted_at: data?.submitted_at ?? now,
    updated_at: now,
  });
  return e2 ? dbFail('refl-write', e2) : { ok: true };
}

/** 受講状況の一覧（管理者向け）。済みの項目と、すべてのリフレクション。 */
export async function listAll(): Promise<
  { ok: true; rows: ProgressRow[]; reflections: (Reflection & { email: string; userName: string; campus: string })[] } | Fail
> {
  const db = supabaseAdmin();
  if (!db) return notConfigured;
  const rows: ProgressRow[] = [];
  // 1回で返る行数には上限があるので、1000行ずつ読む
  for (let from = 0; from < 200000; from += 1000) {
    const { data, error } = await db
      .from(PROGRESS)
      .select('email, user_name, campus, lesson_id, item, done, updated_at')
      .order('email')
      .order('lesson_id')
      .order('item')
      .range(from, from + 999);
    if (error) return dbFail('list', error);
    for (const r of data ?? []) {
      rows.push({
        email: String(r.email),
        userName: String(r.user_name ?? ''),
        campus: String(r.campus ?? ''),
        lessonId: String(r.lesson_id),
        item: String(r.item),
        done: r.done === true,
        updatedAt: String(r.updated_at ?? ''),
      });
    }
    if ((data ?? []).length < 1000) break;
  }
  const { data: refl, error: e2 } = await db.from(REFLECTIONS).select(REFLECTION_COLS).order('submitted_at', { ascending: false });
  if (e2) return dbFail('list-refl', e2);
  return { ok: true, rows, reflections: ((refl ?? []) as ReflectionDbRow[]).map(toReflection) };
}
