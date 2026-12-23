// 採用チャットの窓（widget.js）が、ショウのいまの姿を聞きに来る受け口。ログインなしで、採用サイトから呼ばれる。
//   GET → { ok, level, name, answered, next, toNext, levels:[{ level, name, from }] }
//   読めないとき（Supabase が未設定・表がまだ無い）は { ok:false }。窓は「ひよこ」のまま、育ち具合を出さない。
// 決まりは lib/recruitChat/growth.ts。少しの遅れは気にしないので、CDN に1分だけ置く。
import { LEVELS, growthOf } from '@/lib/recruitChat/growth';
import { isAllowedOrigin, parseOrigins } from '@/lib/recruitChat/guard';
import { countAnswered } from '@/lib/recruitChat/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const origin = req.headers.get('origin');
  const self = new URL(req.url).origin;
  // 採用サイト以外のページから読まれても困らない中身だが、出す先はチャットの受け口とそろえる
  const allowed = isAllowedOrigin(origin, parseOrigins(process.env.RECRUIT_CHAT_ORIGINS), self);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    Vary: 'Origin',
    ...(allowed && origin ? { 'Access-Control-Allow-Origin': origin } : {}),
  };
  if (origin && !allowed) return new Response(JSON.stringify({ ok: false }), { status: 403, headers: { ...headers, 'Cache-Control': 'no-store' } });

  const answered = await countAnswered(2500);
  if (answered === null) {
    return new Response(JSON.stringify({ ok: false }), { headers: { ...headers, 'Cache-Control': 'public, s-maxage=60' } });
  }
  const g = growthOf(answered);
  const body = { ok: true, ...g, levels: LEVELS.map((l) => ({ level: l.level, name: l.name, from: l.from })) };
  return new Response(JSON.stringify(body), {
    headers: { ...headers, 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' },
  });
}
