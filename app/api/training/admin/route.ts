import { getSession } from '@/lib/core/auth';
import { ADMIN_CAMPUS } from '@/lib/core/staff';
import { canViewTrainingStatus, summarizeUsers } from '@/lib/training';
import { listAll } from '@/lib/trainingStore';

export const runtime = 'nodejs';

// 研修の受講状況（全員の進み具合とリフレクション）。GET だけ。
// 見られるのは管理部門と、ロールが管理者の人（lib/training.ts の canViewTrainingStatus）。

export async function GET() {
  const s = getSession();
  if (!s) return Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
  if (!canViewTrainingStatus(s, ADMIN_CAMPUS)) {
    return Response.json({ ok: false, reason: 'forbidden', error: '受講状況を見られるのは管理部門の方だけです。' }, { status: 403 });
  }
  const r = await listAll();
  if (!r.ok) return Response.json(r, { status: r.reason === 'not_configured' ? 503 : 502 });
  return Response.json({ ok: true, users: summarizeUsers(r.rows, r.reflections) });
}
