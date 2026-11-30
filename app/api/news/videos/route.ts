import { getSession } from '@/lib/core/auth';
import { ADMIN_CAMPUS } from '@/lib/core/staff';
import { canPostVideo, validateVideo } from '@/lib/portalNews';
import { addVideo, deleteVideo } from '@/lib/portalVideoStore';
import { isEmployeeRole } from '@/lib/roleAccess';

export const runtime = 'nodejs';

// 「新着のお知らせ」に動画（全体会議のダイジェストなど。智翔館の公式 YouTube）を載せる・取り下げる。
//   POST   { title, url } … 載せる（YouTube の動画のURLだけ）
//   DELETE ?id=           … 取り下げる
// 載せられるのは管理部門と、ロールが管理者の人（lib/portalNews.ts の canPostVideo）。一覧は GET /api/news に入る。

function guard() {
  const session = getSession();
  if (!session) return { error: Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 }) };
  if (!isEmployeeRole(session.role) || !canPostVideo(session, ADMIN_CAMPUS)) {
    return { error: Response.json({ ok: false, reason: 'forbidden', error: '動画を載せられるのは管理部門の方だけです。' }, { status: 403 }) };
  }
  return { session };
}

const statusOf = (reason: string) => (reason === 'not_configured' ? 503 : 502);

export async function POST(req: Request) {
  const g = guard();
  if (g.error) return g.error;
  const body = await req.json().catch(() => ({}));
  const v = validateVideo(body ?? {});
  if (!v.ok) return Response.json({ ok: false, reason: 'invalid', error: v.error }, { status: 400 });
  const r = await addVideo({ ...v.value, postedBy: g.session.name, campus: g.session.campus });
  if (!r.ok) return Response.json(r, { status: statusOf(r.reason) });
  return Response.json({ ok: true });
}

export async function DELETE(req: Request) {
  const g = guard();
  if (g.error) return g.error;
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ ok: false, reason: 'bad_id' }, { status: 400 });
  const r = await deleteVideo(id);
  if (!r.ok) return Response.json(r, { status: statusOf(r.reason) });
  return Response.json({ ok: true });
}
