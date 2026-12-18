import { guard, loadRoster, okImage, scopeOf } from '@/lib/tsuchihyo/api';
import { SOURCES, cleanRatings, filledCount, isTerm, recordId, type Source } from '@/lib/tsuchihyo/model';
import { deleteRecords, loadAll, saveImage, saveRecords, setIntakeStatus } from '@/lib/tsuchihyo/store';

export const runtime = 'nodejs';
export const maxDuration = 60;

// 通知表の行を1件保存する（確定・手入力・修正）。同じ「年度＋学期＋student_id」は上書き。
// { year, term, studentId, ratings, source, image?, intakeId? }
//   image    … 職員が取り込んだ元画像（JPEG の base64）。あれば限定共有フォルダに保存して行に結ぶ
//   intakeId … 生徒送信の受付を確定するとき。受付の画像を行に結び、受付を「済」にする
// 部門・校舎・学年は名簿から写す（画面からは受け取らない）。名簿に見えていない生徒は保存できない。
export async function POST(req: Request) {
  const g = guard();
  if ('res' in g) return g.res;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const year = Number(body.year);
  const term = String(body.term ?? '');
  const studentId = String(body.studentId ?? '').trim();
  if (!Number.isInteger(year) || year < 2020 || year > 2100 || !isTerm(term)) return Response.json({ ok: false, reason: 'bad_term' }, { status: 400 });
  const c = cleanRatings(body.ratings);
  if (!c.ok) return Response.json(c, { status: 400 });
  if (filledCount(c.value) === 0) return Response.json({ ok: false, reason: 'no_rating' }, { status: 400 });
  const source: Source = (SOURCES as readonly string[]).includes(String(body.source)) ? (body.source as Source) : '手入力';

  const roster = await loadRoster(scopeOf(g.session));
  if (!roster.ok) return Response.json(roster, { status: 502 });
  const st = roster.students.find((x) => x.studentId === studentId);
  if (!st) return Response.json({ ok: false, reason: 'student_not_found' }, { status: 404 });

  let fileId = '';
  const intakeId = String(body.intakeId ?? '');
  if (intakeId) {
    const all = await loadAll();
    if (!all.ok) return Response.json(all, { status: 502 });
    const intake = all.intakes.find((i) => i.id === intakeId);
    if (!intake) return Response.json({ ok: false, reason: 'intake_not_found' }, { status: 404 });
    fileId = intake.fileId;
  } else if (body.image != null) {
    if (!okImage(body.image, 2_500_000)) return Response.json({ ok: false, reason: 'bad_image' }, { status: 400 });
    // 画像を保存できなければ、行も保存しない（画面に残して、もう一度保存してもらう）
    const img = await saveImage(`${recordId(year, term, studentId)}.jpg`, body.image, 'image/jpeg');
    if (!img.ok) return Response.json({ ok: false, reason: img.reason }, { status: 502 });
    fileId = img.fileId;
  }

  const r = await saveRecords([{ year, term, studentId, dept: st.dept, campus: st.campus, grade: st.grade, ratings: c.value, fileId, source }], g.session.name);
  if (!r.ok) return Response.json(r, { status: r.reason === 'not_configured' ? 200 : 502 });
  if (intakeId) {
    const done = await setIntakeStatus([intakeId], '済', g.session.name);
    // 行は保存できている。受付が「確認待ち」のまま残ったことだけ知らせる（もう一度確定すれば上書きになるだけ）
    if (!done.ok) return Response.json({ ok: true, item: r.items[0], intakeLeft: true });
  }
  return Response.json({ ok: true, item: r.items[0] });
}

// 行を消す { ids }（「削除」列に 1。シートで 1 を消せば戻る）／受付を取り消す { intakeIds }（まちがい・二重の送信）
export async function DELETE(req: Request) {
  const g = guard();
  if ('res' in g) return g.res;
  const body = (await req.json().catch(() => ({}))) as { ids?: unknown; intakeIds?: unknown };
  const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean).slice(0, 200) : [];
  const intakeIds = Array.isArray(body.intakeIds) ? body.intakeIds.map(String).filter(Boolean).slice(0, 200) : [];
  if (!ids.length && !intakeIds.length) return Response.json({ ok: false, reason: 'bad_id' }, { status: 400 });
  if (ids.length) {
    const roster = await loadRoster(scopeOf(g.session));
    if (!roster.ok) return Response.json(roster, { status: 502 });
    const mine = new Set(roster.students.map((x) => x.studentId));
    // ID は「年度-学期の番号-student_id」。名簿に見えている生徒の行だけ消せる
    if (ids.some((id) => !mine.has(id.split('-').slice(2).join('-')))) return Response.json({ ok: false, reason: 'forbidden' }, { status: 403 });
    const r = await deleteRecords(ids, g.session.name);
    if (!r.ok) return Response.json(r, { status: 502 });
  }
  if (intakeIds.length) {
    const r = await setIntakeStatus(intakeIds, '取消', g.session.name);
    if (!r.ok) return Response.json(r, { status: 502 });
  }
  return Response.json({ ok: true });
}
