import { getSession, verifiedEmail } from '@/lib/core/auth';
import { TRAINING_COURSES, courseProgress, validateReflection } from '@/lib/training';
import { getProgress, saveReflection } from '@/lib/trainingStore';

export const runtime = 'nodejs';

// リフレクション（研修の振り返り）を出す。POST { courseId, trainingDate, summary, learnings, actions }
// その研修（いまは CB研）のすべてにチェックが付いた人だけが出せる（ここでも記録を読み直して確かめる）。出し直すと上書き。

const statusOf = (reason: string) => (reason === 'not_configured' ? 503 : 502);

export async function POST(req: Request) {
  const s = getSession();
  if (!s) return Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
  const email = verifiedEmail();
  if (!email) {
    return Response.json(
      { ok: false, reason: 'not_verified', error: 'リフレクションは、メールアドレスとパスワードでログインすると出せます。' },
      { status: 403 },
    );
  }
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const course = TRAINING_COURSES.find((c) => c.id === b.courseId && c.reflection);
  if (!course) return Response.json({ ok: false, reason: 'bad_course' }, { status: 400 });
  const v = validateReflection(b);
  if (!v.ok) return Response.json({ ok: false, reason: 'invalid', error: v.error }, { status: 400 });

  const p = await getProgress(email);
  if (!p.ok) return Response.json(p, { status: statusOf(p.reason) });
  const cp = courseProgress(course.id, p.progress);
  if (cp.left.length > 0) {
    return Response.json(
      { ok: false, reason: 'not_finished', error: `まだチェックが付いていない研修があります（あと${cp.left.length}件）。` },
      { status: 409 },
    );
  }
  const r = await saveReflection({ email, name: s.name, campus: s.campus }, course.id, course.label, v.value);
  if (!r.ok) return Response.json(r, { status: statusOf(r.reason) });
  return Response.json({ ok: true });
}
