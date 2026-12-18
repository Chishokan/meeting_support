import { hubConfigured } from '@/lib/core/hub';
import LoginForm from './LoginForm';

// ログイン画面。メールアドレス＋パスワード（共通ログイン）だけ。名前ログイン（部門とお名前を選ぶ）は v1.59.0 で廃止。
export const dynamic = 'force-dynamic';

// パスワードを忘れた人の行き先（給与アプリの再設定の画面）。HUB_API_URL の hub-api/ を置き換えて作る。
function forgotUrl(): string {
  const u = process.env.HUB_API_URL || '';
  return u ? u.replace(/hub-api\/?$/, '') + 'password_forgot.php' : '';
}

export default function LoginPage() {
  return <LoginForm hubReady={hubConfigured()} forgotUrl={forgotUrl()} />;
}
