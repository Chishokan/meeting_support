import { getSession, verifiedEmail } from '@/lib/core/auth';
import { findLesson, isLessonItem } from '@/lib/training';
import { getProgress, getReflections, recordDone, recordVideo } from '@/lib/trainingStore';

export const runtime = 'nodejs';

// ヘルプデスク「研修」タブの受講チェック（lib/training.ts の決まり、lib/trainingStore.ts の置き場）。
//   GET  … 自分の記録とリフレクション。{ ok, verified, progress, reflections }
//   POST { kind: 'video', lessonId, youtubeId, seconds: number[], duration } … 動画を再生した秒を足す
//   POST { kind: 'done', lessonId, item }                                    … 資料を開いた（d:番号）・「確認しました」（confirm）
// 記録は、ログインで確かめたメールアドレスごと。従来のログイン（部門と名前を選ぶ）の人は記録しない（verified: false）。
// スタッフ（講師・アルバイト）も使う（lib/roleAccess.ts の helpdesk）。

const statusOf = (reason: string) => (reason === 'not_configured' ? 503 : reason === 'bad_item' ? 400 : 502);

export async function GET() {
  const s = getSession();
  if (!s) return Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
  const email = verifiedEmail();
  if (!email) return Response.json({ ok: true, verified: false, progress: {}, reflections: [] });
  const [p, r] = await Promise.all([getProgress(email), getReflections(email)]);
  if (!p.ok) return Response.json(p, { status: statusOf(p.reason) });
  if (!r.ok) return Response.json(r, { status: statusOf(r.reason) });
  return Response.json({ ok: true, verified: true, progress: p.progress, reflections: r.reflections });
}

export async function POST(req: Request) {
  const s = getSession();
  if (!s) return Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
  const email = verifiedEmail();
  if (!email) {
    return Response.json(
      { ok: false, reason: 'not_verified', error: '受講の記録は、メールアドレスとパスワードでログインすると残せます。' },
      { status: 403 },
    );
  }
  const who = { email, name: s.name, campus: s.campus };
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const lesson = findLesson(String(b.lessonId ?? ''));
  if (!lesson) return Response.json({ ok: false, reason: 'bad_item' }, { status: 400 });

  if (b.kind === 'video') {
    const seconds = Array.isArray(b.seconds) ? b.seconds.slice(0, 30000) : [];
    const r = await recordVideo(who, lesson.id, String(b.youtubeId ?? ''), seconds, Number(b.duration ?? 0));
    if (!r.ok) return Response.json(r, { status: statusOf(r.reason) });
    return Response.json({ ok: true, item: r.item });
  }
  if (b.kind === 'done') {
    const item = String(b.item ?? '');
    // 動画は再生の秒で済みにするので、ここでは受け付けない
    if (item.startsWith('v:') || !isLessonItem(lesson, item)) return Response.json({ ok: false, reason: 'bad_item' }, { status: 400 });
    const r = await recordDone(who, lesson.id, item);
    if (!r.ok) return Response.json(r, { status: statusOf(r.reason) });
    return Response.json({ ok: true });
  }
  return Response.json({ ok: false, reason: 'bad_kind' }, { status: 400 });
}
