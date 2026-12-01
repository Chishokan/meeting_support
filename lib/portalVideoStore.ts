// 「新着のお知らせ」に載せる動画の置き場（サーバ専用）。テーブルは supabase/migrations/0008_portal_videos.sql。
// 決まり（URL の確認・お知らせの形・載せられる人）は lib/portalNews.ts。

import { supabaseAdmin } from '@/lib/core/supabase';
import type { VideoNewsRow } from '@/lib/portalNews';

const TABLE = 'portal_videos';

type Fail = { ok: false; reason: string; code?: string; message?: string };

const dbFail = (where: string, err: { message?: string; code?: string } | null): Fail => {
  const code = err?.code ?? '';
  const message = (err?.message ?? '').slice(0, 200);
  console.log('[portal-videos]', where, code, message);
  return { ok: false, reason: 'db_error', code, message };
};

/**
 * 直近 days 日に載せた動画（新しい順）。
 * データベースが未設定・表がまだ無い（SQL を実行していない）ときは空にする（お知らせのほかの行は止めない）。
 */
export async function listVideos(days: number): Promise<VideoNewsRow[]> {
  const db = supabaseAdmin();
  if (!db) return [];
  try {
    const since = new Date(Date.now() - (days + 1) * 86400000).toISOString();
    const { data, error } = await db
      .from(TABLE)
      .select('id, title, video_id, posted_by, created_at')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) {
      dbFail('list', error);
      return [];
    }
    return (data ?? []).map((r) => ({
      id: String(r.id), title: String(r.title ?? ''), videoId: String(r.video_id ?? ''),
      postedBy: String(r.posted_by ?? ''), createdAt: String(r.created_at ?? ''),
    }));
  } catch {
    return [];
  }
}

export async function addVideo(v: { title: string; videoId: string; postedBy: string; campus: string }): Promise<{ ok: true } | Fail> {
  const db = supabaseAdmin();
  if (!db) return { ok: false, reason: 'not_configured' };
  const { error } = await db.from(TABLE).insert({ title: v.title, video_id: v.videoId, posted_by: v.postedBy, campus: v.campus });
  return error ? dbFail('add', error) : { ok: true };
}

export async function deleteVideo(id: string): Promise<{ ok: true } | Fail> {
  const db = supabaseAdmin();
  if (!db) return { ok: false, reason: 'not_configured' };
  const { error } = await db.from(TABLE).delete().eq('id', id);
  return error ? dbFail('delete', error) : { ok: true };
}
