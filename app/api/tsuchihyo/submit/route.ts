import { CAMPUS_NAMES } from '@/lib/moshi/model';
import { okImage } from '@/lib/tsuchihyo/api';
import { extractRatings } from '@/lib/tsuchihyo/extract';
import { GRADES, schoolYearOf, termOf } from '@/lib/tsuchihyo/model';
import { allowSend, sendState } from '@/lib/tsuchihyo/send';
import { addIntake, saveImage } from '@/lib/tsuchihyo/store';

export const runtime = 'nodejs';
export const maxDuration = 60;

// 生徒・保護者の送信ページ（/t/<合言葉>）からの受付。ログイン不要（開け閉めは lib/tsuchihyo/send.ts）。
// { token, campus, grade, name, crop, full }
//   crop … 評定の表だけを切り抜いた画像。AI にはこれだけを送る（氏名の欄は入らない）
//   full … 通知表の写真の全体。限定共有フォルダに保存し、職員が確認画面で見る（AI には送らない）
// 返すのは受け付けたかどうかだけ（読み取り結果・生徒の一覧は返さない）。
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const st = sendState(String(body.token ?? ''));
  if (st !== 'open') return Response.json({ ok: false, reason: st }, { status: 403 });

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  if (!allowSend(ip)) return Response.json({ ok: false, reason: 'too_many' }, { status: 429 });

  const campus = String(body.campus ?? '');
  const grade = String(body.grade ?? '');
  const name = String(body.name ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!CAMPUS_NAMES.includes(campus)) return Response.json({ ok: false, reason: 'bad_campus' }, { status: 400 });
  if (!(GRADES as readonly string[]).includes(grade)) return Response.json({ ok: false, reason: 'bad_grade' }, { status: 400 });
  if (!name) return Response.json({ ok: false, reason: 'no_name' }, { status: 400 });
  if (!okImage(body.crop, 900_000) || !okImage(body.full, 1_500_000)) return Response.json({ ok: false, reason: 'bad_image' }, { status: 400 });

  const now = new Date();
  const id = `u${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

  // 先に元画像を保存する（保存できなければ受け付けない＝送った人にもう一度送ってもらう）
  const img = await saveImage(`${id}.jpg`, body.full, 'image/jpeg');
  if (!img.ok) return Response.json({ ok: false, reason: 'save_failed' }, { status: 502 });

  // 読み取りは失敗しても受け付ける（職員が画像を見て入れる）
  const ex = await extractRatings(body.crop);

  const r = await addIntake({
    id, year: schoolYearOf(now), term: termOf(now), campus, grade, name,
    fileId: img.fileId, ratings: ex.ok ? ex.ratings : null,
  });
  if (!r.ok) return Response.json({ ok: false, reason: 'save_failed' }, { status: 502 });
  return Response.json({ ok: true });
}
