// 人事が採用チャット（ショウ）に答えを教える画面（/recruit-chat/teach）の受け口。社員のログインが必要。
//   GET  → { ok, lessons:[…], growth:{…}|null }  答えられなかった質問・教えた答え・教えない質問と、いまの姿
//   POST { action:'teach', id, answer } … 答えを教える（直すときも同じ）
//        { action:'skip', id }          … 教えない（教えた答えをやめるときも）
//        { action:'delete', id }        … 行ごと消す（個人のことが書かれた質問など）
//        { action:'add', question, answer } … 質問と答えを自分で足す
// 教えた答えは、次の質問から（サーバごとに最大1分おくれて）採用チャットの答えに使われる。決まりは lib/recruitChat/growth.ts。
import { getSession } from '@/lib/core/auth';
import { LESSON_MAX, growthOf } from '@/lib/recruitChat/growth';
import { addLesson, countAnswered, deleteLesson, listLessons, skipLesson, teachLesson, type Fail } from '@/lib/recruitChat/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

/** 社員だけ（スタッフ＝講師・アルバイトは middleware でも止まる）。 */
function who(): { name: string } | null {
  const s = getSession();
  if (!s || s.role === 'teacher') return null;
  return { name: s.name || '' };
}

const failMessage = (f: Fail) =>
  f.reason === 'not_configured'
    ? '保存先（Supabase）がまだ設定されていません。'
    : f.code === '42P01' || f.code === 'PGRST205'
      ? '保存先の表がまだありません。supabase/migrations/0012_recruit_chat.sql を実行してください。'
      : '保存先の読み書きでエラーになりました。少し時間をおいて、もう一度お試しください。';

export async function GET() {
  if (!who()) return json({ ok: false, error: 'ログインしてください。' }, 401);
  const [list, answered] = await Promise.all([listLessons(), countAnswered(3000)]);
  if (!list.ok) return json({ ok: false, error: failMessage(list) }, 503);
  return json({ ok: true, lessons: list.lessons, growth: answered === null ? null : growthOf(answered) });
}

export async function POST(req: Request) {
  const me = who();
  if (!me) return json({ ok: false, error: 'ログインしてください。' }, 401);
  // ほかのサイトから送らせない（Cookie は SameSite=Lax だが念のため）
  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) return json({ ok: false, error: 'forbidden' }, 403);

  let b: { action?: unknown; id?: unknown; question?: unknown; answer?: unknown } = {};
  try {
    b = await req.json();
  } catch {
    return json({ ok: false, error: '送られた内容が読めません。' }, 400);
  }
  const id = Number(b.id);
  const question = typeof b.question === 'string' ? b.question.trim() : '';
  const answer = typeof b.answer === 'string' ? b.answer.trim() : '';
  const needId = () => Number.isInteger(id) && id > 0;
  const checkAnswer = () =>
    !answer ? '答えを書いてください。' : answer.length > LESSON_MAX.answer ? `答えは${LESSON_MAX.answer}字までにしてください。` : '';

  let res: { ok: true } | Fail;
  switch (b.action) {
    case 'teach': {
      if (!needId()) return json({ ok: false, error: 'どの質問か分かりません。' }, 400);
      const e = checkAnswer();
      if (e) return json({ ok: false, error: e }, 400);
      res = await teachLesson(id, answer, me.name);
      break;
    }
    case 'skip':
      if (!needId()) return json({ ok: false, error: 'どの質問か分かりません。' }, 400);
      res = await skipLesson(id, me.name);
      break;
    case 'delete':
      if (!needId()) return json({ ok: false, error: 'どの質問か分かりません。' }, 400);
      res = await deleteLesson(id);
      break;
    case 'add': {
      if (!question) return json({ ok: false, error: '質問を書いてください。' }, 400);
      if (question.length > LESSON_MAX.question) return json({ ok: false, error: `質問は${LESSON_MAX.question}字までにしてください。` }, 400);
      const e = checkAnswer();
      if (e) return json({ ok: false, error: e }, 400);
      res = await addLesson(question, answer, me.name);
      break;
    }
    default:
      return json({ ok: false, error: 'できない操作です。' }, 400);
  }
  if (!res.ok) return json({ ok: false, error: failMessage(res) }, 503);
  return json({ ok: true });
}
