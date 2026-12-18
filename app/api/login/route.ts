import { NextResponse } from 'next/server';

// 名前ログイン（部門とお名前を選ぶ）は v1.59.0 で廃止した（統合計画 第7段階）。
// 古い画面を開いたままの人が押したときに分かるよう、案内だけを返す。ログインは /api/auth/login（メールアドレス＋パスワード）。
export async function POST() {
  return NextResponse.json(
    { error: '「部門とお名前を選ぶ」入り方は終了しました。メールアドレスとパスワードでログインしてください。' },
    { status: 410 },
  );
}
