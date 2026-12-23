// 採用チャットの「育つ」しくみの置き場（サーバ専用）。表は supabase/migrations/0012_recruit_chat.sql、決まりは lib/recruitChat/growth.ts。
// Supabase が未設定・表がまだ無いときも、採用チャットの答えは止めない（姿は「ひよこ」のまま、記録しないだけ）。

import { supabaseAdmin } from '@/lib/core/supabase';
import { LESSON_MAX, type Lesson } from '@/lib/recruitChat/growth';

const ANSWERS = 'recruit_chat_answers';
const LESSONS = 'recruit_chat_lessons';

export type Fail = { ok: false; reason: string; code?: string; message?: string };

const dbFail = (where: string, err: { message?: string; code?: string } | null): Fail => {
  const code = err?.code ?? '';
  const message = (err?.message ?? '').slice(0, 200);
  console.log('[RECRUIT_CHAT_STORE]', where, code, message);
  return { ok: false, reason: 'db_error', code, message };
};

const notConfigured: Fail = { ok: false, reason: 'not_configured' };

/** 待ちすぎない（採用チャットの答えを遅らせない）。時間切れは null。 */
function withTimeout<T>(p: PromiseLike<T>, ms: number): Promise<T | null> {
  return Promise.race([Promise.resolve(p), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

/** これまでに答えた質問の数。読めないときは null。 */
export async function countAnswered(timeoutMs = 1500): Promise<number | null> {
  const db = supabaseAdmin();
  if (!db) return null;
  try {
    const res = await withTimeout(db.from(ANSWERS).select('id', { count: 'exact', head: true }), timeoutMs);
    if (!res) return null;
    if (res.error) {
      dbFail('count', res.error);
      return null;
    }
    return typeof res.count === 'number' ? res.count : null;
  } catch {
    return null;
  }
}

/** 答えた質問を1つ数える。資料に無くて答えられなかった質問は、人事が教える質問として文も残す。 */
export async function recordAnswer(a: { page: string; unknown: boolean; question: string; aiAnswer: string }): Promise<void> {
  const db = supabaseAdmin();
  if (!db) return;
  try {
    const jobs: PromiseLike<unknown>[] = [db.from(ANSWERS).insert({ page: a.page, unknown: a.unknown })];
    if (a.unknown) {
      jobs.push(
        db.from(LESSONS).insert({
          page: a.page,
          question: a.question.slice(0, LESSON_MAX.question),
          ai_answer: a.aiAnswer.slice(0, 2000),
        }),
      );
    }
    const res = (await withTimeout(Promise.all(jobs), 3000)) as { error: { message?: string; code?: string } | null }[] | null;
    for (const r of res ?? []) if (r?.error) dbFail('record', r.error);
  } catch (e) {
    console.log('[RECRUIT_CHAT_STORE] record', String(e).slice(0, 200));
  }
}

// ---- 人事が教えた答え（指示に入れる）。サーバ1台ごとに1分だけ覚えておく ----
const TAUGHT_TTL_MS = 60 * 1000;
let taughtCache: { at: number; lessons: Lesson[] } | null = null;

export async function taughtLessons(): Promise<Lesson[]> {
  if (taughtCache && Date.now() - taughtCache.at < TAUGHT_TTL_MS) return taughtCache.lessons;
  const db = supabaseAdmin();
  if (!db) return [];
  try {
    const res = await withTimeout(
      db.from(LESSONS).select('question, answer').eq('status', 'taught').order('taught_at', { ascending: true }).limit(200),
      1500,
    );
    if (!res) return taughtCache?.lessons ?? [];
    if (res.error) {
      dbFail('taught', res.error);
      return taughtCache?.lessons ?? [];
    }
    const lessons = ((res.data ?? []) as { question: string; answer: string }[]).map((r) => ({
      question: String(r.question ?? ''),
      answer: String(r.answer ?? ''),
    }));
    taughtCache = { at: Date.now(), lessons };
    return lessons;
  } catch {
    return taughtCache?.lessons ?? [];
  }
}

function forgetTaught() {
  taughtCache = null;
}

// ---- 人事が教える画面（/recruit-chat/teach） ----
export type LessonRow = {
  id: number;
  createdAt: string;
  page: string;
  question: string;
  aiAnswer: string;
  status: 'open' | 'taught' | 'skipped';
  answer: string;
  taughtBy: string;
  taughtAt: string | null;
};

type LessonDbRow = {
  id: number;
  created_at: string;
  page: string | null;
  question: string | null;
  ai_answer: string | null;
  status: string | null;
  answer: string | null;
  taught_by: string | null;
  taught_at: string | null;
};

const toRow = (r: LessonDbRow): LessonRow => ({
  id: Number(r.id),
  createdAt: String(r.created_at ?? ''),
  page: String(r.page ?? 'site'),
  question: String(r.question ?? ''),
  aiAnswer: String(r.ai_answer ?? ''),
  status: r.status === 'taught' || r.status === 'skipped' ? r.status : 'open',
  answer: String(r.answer ?? ''),
  taughtBy: String(r.taught_by ?? ''),
  taughtAt: r.taught_at ? String(r.taught_at) : null,
});

/** 教える画面の一覧（まだ・教えた・教えないの全部。新しい順に、それぞれ200件まで）。 */
export async function listLessons(): Promise<{ ok: true; lessons: LessonRow[] } | Fail> {
  const db = supabaseAdmin();
  if (!db) return notConfigured;
  const cols = 'id, created_at, page, question, ai_answer, status, answer, taught_by, taught_at';
  const res = await Promise.all(
    (['open', 'taught', 'skipped'] as const).map((s) =>
      db.from(LESSONS).select(cols).eq('status', s).order('created_at', { ascending: false }).limit(200),
    ),
  );
  for (const r of res) if (r.error) return dbFail('list', r.error);
  return { ok: true, lessons: res.flatMap((r) => ((r.data ?? []) as LessonDbRow[]).map(toRow)) };
}

/** 答えを教える（直すときも同じ）。 */
export async function teachLesson(id: number, answer: string, by: string): Promise<{ ok: true } | Fail> {
  const db = supabaseAdmin();
  if (!db) return notConfigured;
  const { error } = await db
    .from(LESSONS)
    .update({ status: 'taught', answer, taught_by: by, taught_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) return dbFail('teach', error);
  forgetTaught();
  return { ok: true };
}

/** 教えない（答えなくてよい質問・その人ごとに決まる質問など）。教えた答えをやめるときも、これで「まだ」に戻さず外す。 */
export async function skipLesson(id: number, by: string): Promise<{ ok: true } | Fail> {
  const db = supabaseAdmin();
  if (!db) return notConfigured;
  const { error } = await db
    .from(LESSONS)
    .update({ status: 'skipped', taught_by: by, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) return dbFail('skip', error);
  forgetTaught();
  return { ok: true };
}

/** 行ごと消す（個人のことが書かれた質問など）。 */
export async function deleteLesson(id: number): Promise<{ ok: true } | Fail> {
  const db = supabaseAdmin();
  if (!db) return notConfigured;
  const { error } = await db.from(LESSONS).delete().eq('id', id);
  if (error) return dbFail('delete', error);
  forgetTaught();
  return { ok: true };
}

/** 人事が、質問と答えを自分で足す（訪問者に聞かれる前に教えておく）。 */
export async function addLesson(question: string, answer: string, by: string): Promise<{ ok: true } | Fail> {
  const db = supabaseAdmin();
  if (!db) return notConfigured;
  const now = new Date().toISOString();
  const { error } = await db
    .from(LESSONS)
    .insert({ page: 'site', question, status: 'taught', answer, taught_by: by, taught_at: now, updated_at: now });
  if (error) return dbFail('add', error);
  forgetTaught();
  return { ok: true };
}
